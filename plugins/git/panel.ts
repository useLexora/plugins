import type { ViewContext } from './lexora'

const icons = {
  more: '<path stroke-width="3.2" d="M4.5 12h.02M12 12h.02M19.5 12h.02"/>',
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

export function action(name: keyof typeof icons, label: string, run: () => void) {
  const button = element('button', 'action')
  button.setAttribute('aria-label', label)
  button.append(icon(name))
  button.onclick = run
  return button
}

export function fileLayout(context: ViewContext, change: () => void) {
  const state = context.state
  let tree = !(state && typeof state === 'object' && 'tree' in state && state.tree === false)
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
    void context.setState({ tree })
  }
  context.onEnvironmentChange(update)
  update()
  return { button, get tree() { return tree } }
}

export function pathButton(className: string, depth: number) {
  const button = element('button', className)
  if (depth) {
    button.classList.add('nested')
    button.style.setProperty('--indent', `${Math.min(depth, 10) * 13}px`)
  }
  return button
}

export function panel<T extends { branch: string }>(context: ViewContext, root: HTMLElement, view: 'graph' | 'changes', read: () => Promise<T | null>, draw: (value: T, area: HTMLElement, english: boolean) => void) {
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
  const refresh = action('refresh', '', subscribe)
  header.append(icon('branch'), branch, actions, refresh)
  host.append(header, error, notice, area)
  root.append(style, host)

  function paint() {
    const en = english()
    const label = en ? 'Refresh' : '刷新'
    refresh.setAttribute('aria-label', label)
    const value = snapshot?.value
    branch.textContent = value?.branch || 'Git'
    if (value) {
      notice.textContent = ''
      draw(value, area, en)
    }
    else {
      area.replaceChildren()
      error.textContent = ''
      actions.replaceChildren()
      notice.textContent = ''
      if (snapshot?.status === 'EXTENSION_LOCAL_WORKSPACE_REQUIRED')
        notice.textContent = en ? 'Git requires a local folder. WSL and SSH folders are not supported.' : '请选择本机目录，暂不支持 WSL 和 SSH 工作区。'
      else if (snapshot?.status === 'git_missing')
        notice.textContent = en ? 'Git not found. Install Git or select it in Settings.' : '未检测到 Git，请安装 Git 或在设置中选择 Git 程序。'
      else if (snapshot?.status === 'unsupported_repository')
        notice.textContent = en ? 'This repository layout or configuration is not supported.' : '暂不支持该仓库的目录结构或配置。'
      else if (snapshot?.status === 'ready')
        notice.textContent = en ? 'No Git repository in this folder' : '该目录不是 Git 仓库'
      else if (snapshot)
        notice.textContent = en ? 'Repository unavailable' : '无法读取此仓库'
    }
  }

  async function subscribe() {
    const request = ++revision
    if (!context.visible || context.signal.aborted)
      return
    refresh.disabled = true
    let next: typeof snapshot
    try {
      next = { status: 'ready', value: await read() }
    }
    catch (error) {
      next = { status: error instanceof Error ? error.message : 'failed' }
    }
    if (request !== revision || context.signal.aborted || !context.visible)
      return
    refresh.disabled = false
    snapshot = next
    paint()
  }

  context.workspace.onDidChange(subscribe)
  context.onVisibilityChange(subscribe)
  context.onEnvironmentChange(paint)
  paint()
  subscribe()
  return { actions, paint, notice, error, header, branch, refreshButton: refresh, refresh: subscribe }
}
