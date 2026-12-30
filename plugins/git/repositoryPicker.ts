import type { ViewContext } from './lexora'
import { createGitClient } from './gitClient.ts'

export function repositoryPicker(context: ViewContext, select: (root: string) => void, scan: () => void) {
  const trigger = document.createElement('button')
  trigger.className = 'repo-picker'
  trigger.hidden = true
  trigger.setAttribute('aria-haspopup', 'dialog')
  const name = document.createElement('span')
  trigger.append(name)
  const popup = document.createElement('div')
  popup.className = 'repo-menu'
  popup.popover = 'auto'
  popup.setAttribute('role', 'dialog')
  const query = document.createElement('input')
  query.type = 'search'
  const list = document.createElement('div')
  list.className = 'repo-list'
  const more = document.createElement('button')
  more.className = 'repo-scan'
  popup.append(query, list, more)
  let roots: string[] = []
  let selected = ''
  let generation = 0
  let en = false
  const label = (path: string) => path || (en ? 'Workspace root' : '工作区根目录')

  function close() {
    generation++
    popup.hidePopover()
  }

  function showMatches() {
    const needle = query.value.trim().toLowerCase()
    for (const row of list.children)
      (row as HTMLElement).hidden = !row.firstElementChild!.textContent!.toLowerCase().includes(needle)
  }

  function open() {
    const request = ++generation
    const current = () => request === generation && context.visible && !context.signal.aborted && popup.matches(':popover-open')
    query.value = ''
    const options = roots.map((path) => {
      const row = document.createElement('button')
      const text = document.createElement('span')
      text.textContent = label(path)
      text.title = text.textContent
      const count = document.createElement('span')
      count.className = 'count'
      row.setAttribute('aria-pressed', String(selected === path))
      row.append(text, count)
      row.onclick = () => {
        close()
        select(path)
        trigger.focus()
      }
      return { path, row, count }
    })
    list.replaceChildren(...options.map(item => item.row))
    const rect = trigger.getBoundingClientRect()
    popup.style.left = `${Math.max(3, rect.left)}px`
    popup.style.top = `${rect.bottom + 3}px`
    popup.showPopover()
    query.focus()

    // Limit background reads to the open picker. Leave unknown counts blank, not zero.
    let index = 0
    async function countChanges() {
      while (current() && index < Math.min(options.length, 32)) {
        const item = options[index++]!
        const state = await createGitClient(context.workspace, item.path).changes().catch(() => null)
        if (current() && state?.changes.length)
          item.count.textContent = String(state.changes.length) + (state.limited ? '+' : '')
      }
    }
    void countChanges()
    void countChanges()
  }

  trigger.onclick = () => popup.matches(':popover-open') ? close() : open()
  popup.ontoggle = () => {
    trigger.setAttribute('aria-expanded', String(popup.matches(':popover-open')))
    if (!popup.matches(':popover-open'))
      generation++
  }
  more.onclick = () => {
    close()
    scan()
  }
  query.oninput = showMatches
  popup.onkeydown = (event) => {
    const items = [...list.querySelectorAll<HTMLButtonElement>('button:not([hidden])')]
    if (event.key === 'Enter' && event.target === query && !event.isComposing)
      items[0]?.click()
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const index = items.indexOf(document.activeElement as HTMLButtonElement)
      items[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
      if (event.key === 'ArrowUp' && index === 0)
        query.focus()
    }
  }
  context.onVisibilityChange(visible => { if (!visible) close() })
  function update(paths: string[], root: string, english: boolean) {
    if (roots !== paths || root !== selected || en !== english)
      close()
    roots = paths
    selected = root
    en = english
    trigger.hidden = paths.length <= 1
    name.textContent = label(root)
    name.title = name.textContent
    trigger.setAttribute('aria-label', `${en ? 'Switch repository' : '切换仓库'} · ${name.textContent}`)
    popup.setAttribute('aria-label', en ? 'Repositories' : '仓库')
    query.placeholder = en ? 'Search repositories' : '搜索仓库'
    query.setAttribute('aria-label', query.placeholder)
    more.textContent = en ? 'Scan deeper folders' : '查找更深层的仓库'
  }
  return { trigger, popup, update }
}
