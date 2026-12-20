import type { RepositoryAction, RepositoryActionResult, ViewContext } from './lexora'
import { createFileIcons } from './fileIcons'
import { gitChangeRows } from './gitChangeRows'
import { action, element, icon, panel } from './panel'

const height = 26
const issues = {
  failed: ['操作失败，请检查仓库状态和写入权限。', 'Check the repository and write access.'],
  identity: ['请先配置 Git 用户名和邮箱。', 'Configure your Git user name and email first.'],
  stale: ['文件或暂存区已变化，请检查后重试。', 'The working tree or index changed. Review and retry.'],
  in_progress: ['请先在 Git 中完成当前合并或变基。', 'Finish the current Git operation first.'],
  policy: ['此仓库需要使用本机 Git 完成提交。', 'Complete this commit in your local Git client.'],
  denied: ['此操作不可用，请刷新后重试。', 'Action unavailable. Refresh and try again.'],
  unsaved: ['该文件有未保存的编辑，请先保存。', 'Save your edits to this file first.'],
} as const

export function render(context: ViewContext, root: HTMLElement) {
  const state = context.state
  let tree = !(state && typeof state === 'object' && 'tree' in state && state.tree === false)
  const folded = new Set<string>()
  const list = element('div', 'changes')
  const content = element('div', 'content')
  list.append(content)
  const form = element('div', 'commit-form')
  const message = element('textarea', 'message')
  message.maxLength = 4096
  message.rows = 1
  const submit = element('button', 'submit')
  const submitLabel = element('span', 'submit-label')
  submit.append(icon('check'), submitLabel)
  form.append(message, submit)
  let rows: ReturnType<typeof gitChangeRows> = []
  const icons = createFileIcons(context)
  let en = false
  let busy = false
  let canCommit = false
  let start = -1
  let end = -1

  function updateForm() {
    submit.disabled = busy || !canCommit || !message.value.trim()
    message.style.height = 'auto'
    message.style.height = Math.min(118, message.scrollHeight + 2) + 'px'
  }
  async function apply(action: RepositoryAction) {
    if (busy)
      return
    busy = true
    ui.error.textContent = ''
    const pending = context.data.applyChange(action)
    form.setAttribute('aria-busy', 'true')
    list.setAttribute('aria-busy', 'true')
    updateForm()
    const result: RepositoryActionResult = await pending.catch(() => 'failed' as const)
    if (context.signal.aborted)
      return
    if (result === 'ok') {
      if (action.kind === 'commit' && message.value.trim() === action.message) {
        message.value = ''
        canCommit = false
      }
    }
    else if (result !== 'cancelled')
      ui.error.textContent = issues[result][en ? 1 : 0]
    busy = false
    form.removeAttribute('aria-busy')
    list.removeAttribute('aria-busy')
    updateForm()
  }
  message.oninput = updateForm
  message.onkeydown = (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault()
      submit.click()
    }
  }
  submit.onclick = () => void apply({ kind: 'commit', message: message.value.trim() })

  function drawRows() {
    const first = Math.max(0, Math.floor(list.scrollTop / height) - 5)
    const last = Math.min(rows.length, Math.ceil((list.scrollTop + list.clientHeight) / height) + 5)
    if (first === start && last === end)
      return
    start = first
    end = last
    const body = document.createDocumentFragment()
    for (let i = first; i < last; i++) {
      const item = rows[i]!
      const row = element('div', 'row ' + item.kind)
      const hit = element('button', 'hit')
      row.append(hit)
      row.style.top = i * height + 'px'
      hit.style.paddingInlineStart = (item.kind === 'group' ? 5 : 10 + Math.min(item.depth, 10) * 12 + (tree && item.kind === 'file' ? 18 : 0)) + 'px'
      if (item.kind === 'file') {
        const path = item.path
        row.dataset.gitPath = path
        row.dataset.group = item.group
        hit.classList.toggle('deleted', item.status === 'D')
        hit.append(icons.render(path), element('span', 'name', item.name))
        const slash = path.lastIndexOf('/')
        if (!tree && slash >= 0)
          hit.append(element('span', 'parent', path.slice(0, slash)))
        const open = async (mode: 'index' | 'working' | 'preview') => {
          ui.error.textContent = ''
          if (!await context.data.openChange(path, mode).catch(() => false))
            ui.error.textContent = en ? 'Could not open this file' : '无法打开该文件'
        }
        hit.onclick = () => void open(item.group)
        const tools = element('div', 'tools')
        if (!item.deleted)
          tools.append(action('open', en ? 'Open in new tab' : '新标签预览', () => void open('preview')))
        if (item.group === 'index')
          tools.append(action('unstage', en ? 'Unstage Changes' : '取消暂存', () => void apply({ kind: 'unstage', path })))
        else if (item.status !== 'U') {
          if (item.status === 'M' || item.status === 'D')
            tools.append(action('discard', en ? 'Discard Changes' : '丢弃更改', () => void apply({ kind: 'discard', path })))
          tools.append(action('stage', en ? 'Stage Changes' : '暂存更改', () => void apply({ kind: 'stage', path })))
        }
        const status = element('span', 'status', item.status)
        status.dataset.status = item.status
        row.append(tools, status)
      }
      else {
        hit.setAttribute('aria-expanded', String(!folded.has(item.key)))
        hit.append(icon('arrow'))
        if (item.kind === 'group') {
          const text = item.group === 'index' ? (en ? 'Staged Changes' : '已暂存') : (en ? 'Changes' : '更改')
          hit.append(element('span', 'name', text), element('span', 'count', String(item.count)))
        }
        else {
          row.dataset.gitFolder = item.path
          hit.append(icons.render(item.path, !folded.has(item.key)), element('span', 'name', item.name))
        }
        hit.onclick = () => {
          if (!folded.delete(item.key))
            folded.add(item.key)
          ui.paint()
          content.querySelectorAll<HTMLButtonElement>('.hit')[i - start]?.focus({ preventScroll: true })
        }
      }
      body.append(row)
    }
    content.replaceChildren(body)
    icons.flush()
  }

  const resize = new ResizeObserver(() => {
    drawRows()
    updateForm()
  })
  resize.observe(list)
  context.signal.addEventListener('abort', () => resize.disconnect(), { once: true })
  list.onscroll = drawRows
  const ui = panel(context, root, 'repository.changes', (value, area, english) => {
    icons.reset()
    en = english
    const label = tree ? (en ? 'View as list' : '以列表显示') : (en ? 'View as tree' : '以树形显示')
    ui.actions.replaceChildren(action(tree ? 'list' : 'tree', label, () => {
      tree = !tree
      list.scrollTop = 0
      ui.paint()
      void context.setState({ tree })
    }))
    if (list.parentNode !== area)
      area.replaceChildren(form, list)
    const key = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
    message.placeholder = en ? `Message (${key}+Enter)` : `提交消息 (${key}+Enter)`
    message.setAttribute('aria-label', en ? 'Commit message' : '提交消息')
    submitLabel.textContent = en ? 'Commit' : '提交'
    const conflicts = value.changes.some(item => item.working === 'U')
    canCommit = !value.limited && !conflicts && value.changes.some(item => item.index)
    updateForm()
    rows = gitChangeRows(value.changes, tree, folded)
    content.style.height = rows.length * height + 'px'
    start = -1
    drawRows()
    if (value.limited)
      ui.notice.textContent = en ? 'Some changes are hidden. Commit in Git.' : '部分更改未显示，请使用 Git 提交。'
    else if (!rows.length)
      ui.notice.textContent = en ? 'No changes' : '没有更改'
    else if (conflicts)
      ui.notice.textContent = en ? 'Resolve conflicts before committing.' : '请先解决冲突。'
  })
}
