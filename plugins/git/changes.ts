import type { Changes, RepositoryAction, RepositoryActionResult } from './gitTypes'
import type { ViewContext } from './lexora'
import type { createGitClient } from './gitClient'
import { createFileIcons } from './fileIcons.ts'
import { discardPaths, gitChangeRows, selectionPaths } from './gitChangeRows.ts'
import { action, element, fileLayout, icon, panel, pathButton } from './panel.ts'

const height = 26
const issues = {
  failed: ['操作失败，请检查仓库状态和写入权限。', 'Check the repository and write access.'],
  identity: ['请先配置 Git 用户名和邮箱。', 'Configure your Git user name and email first.'],
  stale: ['文件或暂存区已变化，请检查后重试。', 'The working tree or index changed. Review and retry.'],
  in_progress: ['请先在 Git 中完成当前合并或变基。', 'Finish the current Git operation first.'],
  policy: ['请在仓库所在环境中使用 Git 完成提交。', 'Complete this commit with Git in the repository environment.'],
  denied: ['此操作不可用，请刷新后重试。', 'Action unavailable. Refresh and try again.'],
  unsaved: ['该文件有未保存的编辑，请先保存。', 'Save your edits to this file first.'],
} as const

async function confirmChange(context: ViewContext, snapshot: Changes, action: RepositoryAction, en: boolean, root: string) {
  const { confirm } = context.workspace
  const prefix = root ? `${root}\n\n` : ''
  if (action.kind === 'commit') {
    const count = snapshot.changes.filter(file => file.index).length
    return confirm({
      title: en ? `Commit ${count} staged files to ${snapshot.branch}?` : `将 ${count} 个已暂存文件提交到 ${snapshot.branch}？`,
      content: prefix + action.message,
      accept: en ? 'Commit' : '提交',
    })
  }
  if (action.kind === 'discard' || action.kind === 'discardMany') {
    const paths = 'path' in action ? [action.path] : action.paths
    const warning = en ? 'Restore from the index. This cannot be undone.' : '以下文件将恢复为暂存区中的版本。此操作无法撤销。'
    return confirm({
      title: en ? `Discard unstaged changes to ${paths.length} ${paths.length === 1 ? 'file' : 'files'}?` : `丢弃 ${paths.length} 个文件的未暂存更改？`,
      content: `${prefix}${warning}\n\n${paths.join('\n')}`,
      accept: en ? 'Discard Changes' : '丢弃更改',
      destructive: true,
    })
  }
  if (!('paths' in action))
    return true
  const paths = new Set(action.paths)
  const partial = snapshot.changes.filter(file => paths.has(file.path) && file.working && file.index).length
  const unstage = action.kind === 'unstageMany'
  const verb = unstage ? (en ? 'Unstage' : '取消暂存') : (en ? 'Stage' : '暂存')
  const warning = partial
    ? en
      ? `${partial} partially staged files. ${unstage ? 'All their changes will be unstaged.' : 'Their working copies will replace the staged versions.'}\n\n`
      : `${partial} 个文件已部分暂存。${unstage ? '这些文件的所有更改都将回到工作区。' : '这些文件的工作区版本将替换暂存区版本。'}\n\n`
    : ''
  return confirm({
    title: en ? `${verb} ${paths.size} files?` : `${verb}这 ${paths.size} 个文件？`,
    content: prefix + warning + action.paths.join('\n'),
    accept: verb,
  })
}

export function createChangeOpener(context: ViewContext, active: () => Pick<ReturnType<typeof createGitClient>, 'diff' | 'path'>) {
  let revision = 0
  context.onVisibilityChange(() => { revision++ })
  return async (path: string, mode: 'index' | 'working' | 'preview', label: string) => {
    const request = ++revision
    const git = active()
    const current = () => request === revision && git === active() && context.visible && !context.signal.aborted
    if (!current())
      return
    try {
      let opened: boolean
      if (mode === 'preview') {
        opened = await context.workspace.openFile(git.path(path))
      }
      else {
        const result = await git.diff(path, mode)
        if (!current())
          return
        opened = await context.workspace.openDiff({ key: mode, path: git.path(path), label, result })
      }
      if (current())
        return opened
    }
    catch {
      if (current())
        return false
    }
  }
}

export function render(context: ViewContext, root: HTMLElement) {
  const openChange = createChangeOpener(context, () => ui.git)
  const drafts = new Map<string, { message: string, folded: Set<string>, selected: string, top: number }>()
  let folded = new Set<string>()
  let restoreTop = 0
  const list = element('div', 'changes')
  const layout = fileLayout(context, () => {
    list.scrollTop = 0
    ui.paint()
  })
  const content = element('div', 'content')
  list.append(content)
  const form = element('div', 'commit-form')
  const message = element('textarea', 'message')
  message.maxLength = 4096
  message.rows = 1
  const mac = /Mac/.test(navigator.platform)
  message.setAttribute('aria-keyshortcuts', mac ? 'Meta+Enter' : 'Control+Enter')
  const submit = element('button', 'submit')
  const submitLabel = element('span', 'submit-label')
  submit.append(icon('check'), submitLabel)
  form.append(message, submit)
  let rows: ReturnType<typeof gitChangeRows> = []
  const icons = createFileIcons(context)
  let snapshot: Changes
  let selected = ''
  let en = false
  let busy = false
  let canCommit = false
  let start = -1
  let end = -1

  function updatePlaceholder() {
    const label = en ? 'Message' : '提交消息'
    message.placeholder = list.clientWidth < 190 ? label : `${label} (${mac ? '⌘' : 'Ctrl'}+Enter)`
  }
  function updateForm() {
    submit.disabled = busy || !canCommit || !message.value.trim()
    message.style.height = 'auto'
    message.style.height = Math.min(118, message.scrollHeight + 2) + 'px'
  }
  async function apply(action: RepositoryAction) {
    if (busy || !list.isConnected)
      return
    busy = true
    ui.picker.disabled = true
    ui.error.textContent = ''
    const reviewed = snapshot
    const git = ui.git
    const pending = confirmChange(context, reviewed, action, en, git.root).then(accepted =>
      accepted && git === ui.git && context.visible && !context.signal.aborted ? git.apply(reviewed, action) : 'cancelled' as const)
    form.setAttribute('aria-busy', 'true')
    list.setAttribute('aria-busy', 'true')
    updateForm()
    const result: RepositoryActionResult = await pending.catch(() => 'failed' as const)
    if (context.signal.aborted)
      return
    ui.picker.disabled = false
    if (git === ui.git && (result === 'ok' || result === 'stale'))
      void ui.refresh()
    if (result === 'ok' && git === ui.git) {
      if (action.kind === 'commit' && message.value.trim() === action.message) {
        message.value = ''
        canCommit = false
      }
    }
    else if (git === ui.git && result !== 'cancelled' && result !== 'ok')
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
      const hit = pathButton('hit', item.depth)
      const tools = element('div', 'tools')
      row.append(hit, tools)
      row.style.top = i * height + 'px'
      if (item.kind === 'file') {
        const path = item.path
        row.dataset.gitPath = path
        row.dataset.group = item.group
        hit.classList.toggle('deleted', item.status === 'D')
        hit.setAttribute('aria-current', String(item.key === selected))
        hit.title = path
        hit.append(icons.render(path), element('span', 'name', item.name))
        const slash = path.lastIndexOf('/')
        if (!layout.tree && slash >= 0)
          hit.append(element('span', 'parent', path.slice(0, slash)))
        const open = async (mode: 'index' | 'working' | 'preview') => {
          ui.error.textContent = ''
          const label = item.status === 'D' ? (en ? 'Deleted' : '已删除')
            : item.status === '?' ? (en ? 'Untracked' : '未跟踪')
              : mode === 'index' ? (en ? 'Staged' : '已暂存') : (en ? 'Changes' : '更改')
          const opened = await openChange(path, mode, label)
          if (opened === false) {
            ui.error.textContent = en ? 'Could not open this file' : '无法打开该文件'
          }
          else if (opened && mode !== 'preview') {
            selected = item.key
            content.querySelector('[aria-current=true]')?.setAttribute('aria-current', 'false')
            hit.setAttribute('aria-current', 'true')
          }
        }
        hit.onclick = () => void open(item.group)
        if (!item.deleted)
          tools.append(action('open', en ? 'Open in new tab' : '新标签预览', () => void open('preview')))
        if (item.group === 'working' && (item.status === 'M' || item.status === 'D'))
          tools.append(action('discard', en ? 'Discard changes' : '丢弃更改', () => void apply({ kind: 'discard', path })))
        if (item.group === 'index')
          tools.append(action('unstage', en ? 'Unstage Changes' : '取消暂存', () => void apply({ kind: 'unstage', path })))
        else if (item.status !== 'U')
          tools.append(action('stage', en ? 'Stage Changes' : '暂存更改', () => void apply({ kind: 'stage', path })))
        const status = element('span', 'status', item.status)
        status.dataset.status = item.status
        row.append(status)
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
        const paths = selectionPaths(snapshot.changes, item.group, item.path)
        if (!snapshot.limited && paths.length) {
          const stage = item.group === 'working'
          const label = item.kind === 'group'
            ? stage ? (en ? 'Stage all changes' : '暂存全部更改') : (en ? 'Unstage all changes' : '取消全部暂存')
            : (stage ? (en ? 'Stage folder' : '暂存目录') : (en ? 'Unstage folder' : '取消暂存目录')) + ' ' + item.path
          if (stage) {
            const tracked = discardPaths(snapshot.changes, item.path)
            const discardLabel = item.kind === 'group'
              ? (en ? 'Discard all tracked changes' : '丢弃全部已跟踪更改')
              : (en ? 'Discard changes in ' : '丢弃目录更改 ') + item.path
            if (tracked.length)
              tools.append(action('discard', discardLabel, () => void apply({ kind: 'discardMany', paths: tracked })))
          }
          tools.append(action(stage ? 'stage' : 'unstage', label, () => void apply({ kind: stage ? 'stageMany' : 'unstageMany', paths })))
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
    updatePlaceholder()
    updateForm()
  })
  resize.observe(list)
  context.signal.addEventListener('abort', () => resize.disconnect(), { once: true })
  list.onscroll = drawRows
  const ui = panel(context, root, 'changes', layout, git => git.changes(), (value, area, english) => {
    icons.reset()
    en = english
    snapshot = value
    if (list.parentNode !== area) {
      ui.actions.replaceChildren(layout.button)
      area.replaceChildren(form, list)
    }
    updatePlaceholder()
    message.setAttribute('aria-label', en ? 'Commit message' : '提交消息')
    const staged = value.changes.filter(item => item.index).length
    submitLabel.textContent = staged
      ? (en ? `Commit (${staged})` : `提交 (${staged})`)
      : (en ? 'Commit' : '提交')
    const conflicts = value.changes.some(item => item.working === 'U')
    canCommit = !value.limited && !conflicts && staged > 0
    updateForm()
    rows = gitChangeRows(value.changes, layout.tree, folded)
    content.style.height = rows.length * height + 'px'
    if (restoreTop) {
      list.scrollTop = restoreTop
      restoreTop = 0
    }
    start = -1
    drawRows()
    if (value.limited)
      ui.notice.textContent = en ? 'Some changes are hidden. Commit in Git.' : '部分更改未显示，请使用 Git 提交。'
    else if (!rows.length)
      ui.notice.textContent = en ? 'No changes' : '没有更改'
    else if (conflicts)
      ui.notice.textContent = en ? 'Resolve conflicts before committing.' : '请先解决冲突。'
  }, (previous, next) => {
    drafts.set(previous, { message: message.value, folded, selected, top: list.scrollTop })
    const draft = drafts.get(next)
    folded = draft?.folded ?? new Set()
    message.value = draft?.message ?? ''
    selected = draft?.selected ?? ''
    restoreTop = draft?.top ?? 0
    list.scrollTop = 0
    rows = []
    content.replaceChildren()
  })
}
