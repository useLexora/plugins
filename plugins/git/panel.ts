import type { ViewContext } from './lexora'
import { createGitClient } from './gitClient.ts'
import { discoverRepositories } from './gitRepositories.ts'
import { repositoryPicker } from './repositoryPicker.ts'

const icons = {
  copy: '<rect x="8" y="7" width="12" height="14" rx="2.5"/><path d="M4 16V5a2 2 0 0 1 2-2h9"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  search: '<circle cx="10" cy="10" r="7.25"/><path d="m15.5 15.5 6 6"/>',
  stage: '<path stroke-width="2.05" d="M5.25 12h13.5M12 5.25v13.5"/>',
  unstage: '<path stroke-width="2.05" d="M5.25 12h13.5"/>',
  discard: '<path d="M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12h-4"/>',
  open: '<path d="M14 4h6v6M20 4l-9.5 9.5M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  branch: '<circle cx="6" cy="5" r="2.35"/><circle cx="6" cy="19" r="2.35"/><circle cx="18" cy="5" r="2.35"/><path d="M6 7.5v9M18 7.5c0 7-12 2.5-12 9"/>',
  refresh: '<path d="M20 10a8.2 8.2 0 1 0-.45 5M20 4.5v5.7h-5.7"/>',
  list: '<path d="M9.75 5.25h10.5M9.75 12h10.5M9.75 18.75h10.5"/><g fill="currentColor" stroke="none"><circle cx="4.5" cy="5.25" r="1.45"/><circle cx="4.5" cy="12" r="1.45"/><circle cx="4.5" cy="18.75" r="1.45"/></g>',
  tree: '<path d="M3.75 5.25h16.5M4.5 9.75v6.75a2.25 2.25 0 0 0 2.25 2.25h1.5M4.5 12h3.75M12.75 12h7.5M12.75 18.75h7.5"/>',
  arrow: '<path d="m8 5 7 7-7 7"/>',
  folder: '<path fill="currentColor" d="M3 5h7l2 2h9v12H3z"/>',
  file: '<path d="M5 3h8l6 6v12H5zM13 3v6h6M8.5 13h7m-7 4h5"/>',
}

export function icon(name: keyof typeof icons) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add(name)
  svg.innerHTML = icons[name]
  return svg
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined)
    node.textContent = text
  return node
}

export function action(name: keyof typeof icons, label: string, run: (event: MouseEvent) => void) {
  const button = element('button', 'action')
  button.setAttribute('aria-label', label)
  button.append(icon(name))
  button.onclick = run
  return button
}

export function fileLayout(context: ViewContext, change: () => void) {
  const state = context.state
  let tree = !(state && typeof state === 'object' && 'tree' in state && state.tree === false)
  let repository = state && typeof state === 'object' && 'repository' in state && typeof state.repository === 'string' ? state.repository : ''
  const save = () => void context.setState({ tree, repository }).catch(() => {})
  const button = element('button', 'action layout-switch')
  function update() {
    const en = context.environment.language === 'en-US'
    const label = tree ? (en ? 'Tree · Switch to list' : '当前为目录树，切换为列表')
      : (en ? 'List · Switch to tree' : '当前为列表，切换为目录树')
    button.setAttribute('aria-label', label)
    button.replaceChildren(icon(tree ? 'tree' : 'list'))
  }
  button.onpointerenter = () => button.classList.remove('dismissed')
  button.onclick = () => {
    button.classList.add('dismissed')
    tree = !tree
    update()
    change()
    save()
  }
  context.onEnvironmentChange(update)
  update()
  return {
    button, get tree() { return tree }, get repository() { return repository },
    remember(path: string) {
      if (path !== repository) {
        repository = path
        save()
      }
    },
  }
}

export function pathButton(className: string, depth: number) {
  const button = element('button', className)
  if (depth) {
    button.classList.add('nested')
    button.style.setProperty('--indent', `${Math.min(depth, 10) * 13}px`)
  }
  return button
}

export function panel<T extends { branch: string }>(
  context: ViewContext, root: HTMLElement, view: 'graph' | 'changes', layout: ReturnType<typeof fileLayout>,
  read: (git: ReturnType<typeof createGitClient>) => Promise<T | null>,
  draw: (value: T, area: HTMLElement, english: boolean) => void,
  switched: (previous: string, next: string) => void,
) {
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = new URL('./style.css', import.meta.url).href
  const host = element('section', 'repository')
  host.dataset.gitView = view
  const header = element('header', 'toolbar')
  const branch = element('span', 'branch-name', 'Git')
  const actions = element('div', 'actions')
  const area = element('div', 'area')
  const error = element('div', 'notice problem')
  error.setAttribute('role', 'alert')
  const notice = element('div', 'notice')
  notice.setAttribute('role', 'status')
  const english = () => context.environment.language === 'en-US'
  let revision = 0
  let snapshot: { value?: T | null, status: string } | undefined
  let git = createGitClient(context.workspace)
  let roots: string[] = []
  let limited = false
  let deep = layout.repository.includes('/')
  const scan = () => {
    deep = true
    void subscribe(true)
  }
  const refresh = action('refresh', '', event => event.shiftKey ? scan() : void subscribe(true))
  const picker = repositoryPicker(context, (path) => {
    if (path !== git.root && roots.includes(path) && !picker.trigger.disabled) {
      switchTo(path)
      void subscribe()
    }
  }, scan)
  const scanNotice = element('div', 'notice scan-notice')
  header.append(picker.trigger, icon('branch'), branch, actions, refresh)
  host.append(header, error, notice, scanNotice, area, picker.popup)
  root.append(style, host)

  function switchTo(path: string) {
    layout.remember(path)
    if (path === git.root)
      return
    const previous = git.root
    git = createGitClient(context.workspace, path)
    switched(previous, path)
    snapshot = undefined
    paint()
  }

  function paint() {
    const en = english()
    picker.update(roots, git.root, en)
    scanNotice.textContent = limited ? (en ? 'Some folders could not be scanned.' : '部分目录未能扫描。') : ''
    refresh.setAttribute('aria-label', en ? 'Refresh' : '刷新')
    if (roots.length === 1 && !deep)
      refresh.setAttribute('aria-description', en ? 'Shift + click to scan deeper folders' : '按住 Shift 点击可查找更深层的仓库')
    else
      refresh.removeAttribute('aria-description')
    const value = snapshot?.value
    branch.textContent = value?.branch || 'Git'
    if (git.root && roots.length === 1)
      branch.textContent = `${git.root} · ${branch.textContent}`
    branch.title = branch.textContent
    if (value) {
      notice.textContent = ''
      draw(value, area, en)
    }
    else {
      area.replaceChildren()
      error.textContent = ''
      actions.replaceChildren()
      notice.textContent = ''
      if (snapshot?.status === 'git_missing')
        notice.textContent = en ? 'Git not found. Install Git in this workspace environment or select a path for local folders in Settings.' : '未检测到 Git。请在工作区所在环境安装 Git；本机目录也可在设置中选择程序。'
      else if (snapshot?.status === 'unsupported_repository')
        notice.textContent = en ? 'This repository layout or configuration is not supported.' : '暂不支持该仓库的目录结构或配置。'
      else if (snapshot?.status === 'ready') {
        notice.textContent = en ? 'No Git repositories found' : '未找到 Git 仓库'
        const find = element('button', 'retry', en ? 'Scan deeper folders' : '查找更深层的仓库')
        find.onclick = scan
        notice.append(find)
      }
      else if (snapshot)
        notice.textContent = en ? 'Repository unavailable' : '无法读取此仓库'
    }
  }

  async function subscribe(rescan = false): Promise<void> {
    const request = ++revision
    const current = () => request === revision && !context.signal.aborted && context.visible
    if (!current())
      return
    refresh.disabled = true
    let next: typeof snapshot
    try {
      if (rescan || !roots.length) {
        const result = await discoverRepositories(context.workspace, deep, current)
        if (!result || !current())
          return
        roots = result.roots
        limited = result.limited
        if (roots.length)
          switchTo(roots.includes(layout.repository) ? layout.repository : roots[0]!)
        else if (result.unsupported)
          throw new Error('unsupported_repository')
      }
      const value = roots.length ? await read(git) : null
      if (current() && !value && roots.length && !rescan)
        return subscribe(true)
      next = { status: 'ready', value }
    }
    catch (error) {
      next = { status: error instanceof Error ? error.message : 'failed' }
    }
    if (!current())
      return
    refresh.disabled = false
    snapshot = next
    paint()
  }

  context.workspace.onDidChange(() => void subscribe())
  context.onVisibilityChange(() => void subscribe())
  context.onEnvironmentChange(paint)
  paint()
  void subscribe()
  return { actions, paint, notice, error, header, branch, refreshButton: refresh, refresh: subscribe, picker: picker.trigger, get git() { return git } }
}
