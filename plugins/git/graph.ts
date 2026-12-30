import type { Commit } from './commitGraph'
import type { RepositoryCommit } from './gitTypes'
import type { ViewContext } from './lexora'
import { createFileIcons } from './fileIcons'
import { fileRows } from './gitChangeRows'
import { historyLog } from './historyLog'
import { action, element, fileLayout, icon, panel, pathButton } from './panel'

function separator(container: HTMLElement, vertical: boolean, label: string) {
  const handle = element('div', vertical ? 'separator vertical' : 'separator horizontal')
  handle.setAttribute('role', 'separator')
  handle.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal')
  handle.setAttribute('aria-label', label)
  handle.tabIndex = 0
  let value = vertical ? 60 : 40
  const set = (next: number) => {
    value = Math.min(80, Math.max(20, next))
    handle.setAttribute('aria-valuenow', String(Math.round(value)))
    container.style.setProperty(vertical ? '--left' : '--top', value + '%')
  }
  set(value)
  handle.onpointerdown = event => handle.setPointerCapture(event.pointerId)
  handle.onpointermove = (event) => {
    if (!handle.hasPointerCapture(event.pointerId))
      return
    const box = container.getBoundingClientRect()
    set(100 * (vertical ? (event.clientX - box.x) / box.width : (event.clientY - box.y) / box.height))
  }
  handle.onkeydown = (event) => {
    if (event.key === (vertical ? 'ArrowLeft' : 'ArrowUp'))
      set(value - 3)
    else if (event.key === (vertical ? 'ArrowRight' : 'ArrowDown'))
      set(value + 3)
    else
      return
    event.preventDefault()
  }
  handle.ondblclick = () => set(vertical ? 60 : 40)
  return handle
}

function counts(add: number | null, remove: number | null) {
  const node = element('span', 'numbers')
  if (add)
    node.append(element('span', 'plus', `+${add}`))
  if (remove)
    node.append(element('span', 'minus', `−${remove}`))
  return node
}

export function render(context: ViewContext, root: HTMLElement) {
  const folded = new Set<string>()
  const icons = createFileIcons(context)
  const detail = element('section', 'detail')
  const info = element('div', 'info')
  const files = element('div', 'history-files')
  const stats = element('div', 'stats')
  const paths = element('div', 'paths')
  files.append(stats, paths)
  let en = context.environment.language === 'en-US'
  let selected: Commit | undefined
  let data: RepositoryCommit | undefined
  const layout = fileLayout(context, () => {
    if (data)
      drawPaths(data)
  })
  let opened = ''
  let revision = 0
  let iconsRevision = context.environment.fileIconRevision
  let preview = 0
  const history = historyLog(context, cursor => ui.git.history(cursor), select, () => ui.refresh())
  const ui = panel(context, root, 'graph', layout, git => git.history(), (page, area, english) => {
    en = english
    if (detail.parentNode !== area) {
      ui.actions.replaceChildren(history.search)
      area.replaceChildren(history.log, divider, detail)
      history.invalidate()
      selected = undefined
      data = undefined
    }
    if (!page.commits.length)
      ui.notice.textContent = en ? 'No commits yet' : '暂无提交'
    const changed = history.update(page, en)
    if (!changed && data && iconsRevision === context.environment.fileIconRevision)
      return
    iconsRevision = context.environment.fileIconRevision
    icons.reset()
    if (selected && data) {
      metadata(selected)
      renderFiles(data)
    }
  }, () => {
    history.reset()
    host.dataset.page = 'log'
    void select(undefined, false)
  })
  const host = ui.header.parentElement!
  const divider = separator(host, true, en ? 'History width' : '提交图宽度')
  detail.append(info, separator(detail, false, en ? 'Message height' : '提交信息高度'), files)
  ui.branch.replaceWith(history.refs)
  ui.refreshButton.addEventListener('click', () => history.invalidate())

  function metadata(commit: Commit) {
    const caption = element('div', 'caption', en ? 'Commit message' : '提交信息')
    const back = action('back', en ? 'Back to graph' : '返回提交图', () => {
      host.dataset.page = 'log'
      history.log.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({ preventScroll: true })
    })
    back.classList.add('compact-back')
    caption.prepend(back)
    const message = data?.message ?? commit.summary
    const newline = message.indexOf('\n')
    const title = element('h2', 'subject', newline < 0 ? message : message.slice(0, newline))
    info.replaceChildren(caption, title)
    if (newline >= 0)
      info.append(element('p', 'body', message.slice(newline + 1).replace(/^\n/, '')))
    const meta = element('dl', 'meta')
    const field = (label: string, value: string) => {
      const item = element('dd', '', value)
      meta.append(element('dt', '', label), item)
      return item
    }
    field(en ? 'Author' : '作者', commit.author)
    field(en ? 'Date' : '日期', new Date(commit.time * 1000).toLocaleString(context.environment.language, { dateStyle: 'medium', timeStyle: 'short' }))
    const sha = field(en ? 'Commit' : '提交', commit.id.slice(0, 7))
    sha.className = 'oid'
    sha.title = commit.id
    const copy = action('copy', en ? 'Copy commit hash' : '复制提交哈希', async () => {
      try {
        await context.clipboard.write({ text: commit.id })
        copy.replaceChildren(icon('check'))
        setTimeout(() => copy.replaceChildren(icon('copy')), 1400)
      }
      catch {
        sha.textContent = commit.id
      }
    })
    sha.append(copy)
    if (commit.parents.length) {
      const parents = field(en ? 'Parents' : '父提交', '')
      for (const id of commit.parents) {
        const button = element('button', 'oid', id.slice(0, 7))
        button.title = id
        button.disabled = !history.has(id)
        button.onclick = () => history.jump(id)
        parents.append(button)
      }
    }
    info.append(meta)
  }

  async function select(commit: Commit | undefined, reveal: boolean) {
    if (reveal)
      host.dataset.page = 'details'
    if (reveal && selected?.id === commit?.id && data)
      return
    const request = ++revision
    closeDiff(false)
    selected = commit
    data = undefined
    folded.clear()
    info.scrollTop = paths.scrollTop = 0
    info.replaceChildren()
    stats.replaceChildren()
    paths.replaceChildren()
    if (!commit)
      return
    metadata(commit)
    paths.append(element('div', 'notice', en ? 'Loading…' : '正在加载…'))
    try {
      const result = await ui.git.commit(commit.id)
      if (request !== revision || context.signal.aborted)
        return
      data = result
      metadata(commit)
      renderFiles(result)
    }
    catch {
      if (request !== revision || context.signal.aborted)
        return
      const retry = element('button', 'retry', en ? 'Could not load commit · Retry' : '无法加载提交详情 · 重试')
      retry.onclick = () => void select(commit, true)
      paths.replaceChildren(retry)
    }
  }

  function renderFiles(commit: RepositoryCommit) {
    const sum = (key: 'additions' | 'deletions') => commit.files.reduce((n, file) => n + (file[key] ?? 0), 0)
    const caption = element('span', 'caption')
    caption.append(element('span', 'title', en ? 'Changed files' : '变更文件'), ' ', element('span', 'total', String(commit.files.length)))
    stats.replaceChildren(caption, layout.button, counts(sum('additions'), sum('deletions')))
    drawPaths(commit)
  }

  function drawPaths(commit: RepositoryCommit) {
    const body = document.createDocumentFragment()
    if (commit.limited)
      body.append(element('div', 'notice', en ? 'Commit details are truncated.' : '提交信息或变更列表仅显示了一部分。'))
    else if (!commit.files.length)
      body.append(element('div', 'notice', en ? 'No file changes' : '没有文件变更'))
    for (const item of fileRows(commit.files, 'history', layout.tree, folded)) {
      const button = pathButton('history-path', item.depth)
      button.title = item.path
      const name = element('span', 'name', item.name)
      if (item.kind === 'folder') {
        const expanded = !folded.has(item.key)
        button.setAttribute('aria-expanded', String(expanded))
        button.append(icon('arrow'), icons.render(item.path, expanded), name)
        button.onclick = () => {
          if (!folded.delete(item.key))
            folded.add(item.key)
          drawPaths(commit)
        }
      }
      else {
        const file = item.file
        button.dataset.path = file.path
        button.setAttribute('aria-current', String(file.path === opened))
        const text = element('span', 'path-text')
        text.append(name)
        if (!layout.tree && file.path.includes('/'))
          text.append(element('span', 'parent', file.path.slice(0, file.path.lastIndexOf('/'))))
        const status = element('span', 'status', file.status)
        status.dataset.status = file.status
        text.append(counts(file.additions, file.deletions), status)
        button.classList.toggle('deleted', file.status === 'D')
        button.append(icons.render(file.path), text)
        button.onclick = () => void openDiff(commit.id, file.path, button)
      }
      body.append(button)
    }
    paths.replaceChildren(body)
    icons.flush()
  }

  let position = 0
  function closeDiff(focus: boolean) {
    preview++
    if (!opened)
      return
    opened = ''
    delete host.dataset.preview
    paths.querySelector('[aria-current=true]')?.setAttribute('aria-current', 'false')
    void context.workspace.closePreview().catch(() => {})
    if (focus) {
      host.dataset.page = 'log'
      history.log.scrollTop = position
      history.log.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({ preventScroll: true })
    }
  }

  async function openDiff(id: string, path: string, button: HTMLButtonElement) {
    const request = ++preview
    ui.error.textContent = ''
    try {
      const git = ui.git
      const result = await git.commitDiff(id, path)
      if (request !== preview || !context.visible || context.signal.aborted)
        return
      if (!opened)
        position = history.log.scrollTop
      opened = path
      host.dataset.preview = 'true'
      paths.querySelector('[aria-current=true]')?.setAttribute('aria-current', 'false')
      button.setAttribute('aria-current', 'true')
      const base = selected?.parents[0]?.slice(0, 7) ?? '∅'
      await context.workspace.previewDiff({
        path: git.path(path), result,
        backLabel: en ? 'Graph' : '返回提交图',
        description: `${base} → ${id.slice(0, 7)}`,
        share: Number(divider.getAttribute('aria-valuenow')) / 100,
      })
    }
    catch {
      if (request === preview)
        ui.error.textContent = en ? 'Could not open this diff.' : '无法打开该历史差异。'
    }
    if (request === preview && !context.signal.aborted)
      closeDiff(true)
  }

  context.onVisibilityChange((visible) => {
    if (!visible && !opened) {
      preview++
      if (!data) {
        revision++
        history.invalidate()
      }
    }
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (opened)
        closeDiff(true)
      else if (!(event.target instanceof HTMLInputElement))
        host.dataset.page = 'log'
    }
  }, { signal: context.signal })
}
