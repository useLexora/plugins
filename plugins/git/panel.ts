import type { Disposable, ExtensionDataSnapshot, ViewContext } from './lexora'

const icons = {
  stage: '<path d="M3 10h14M10 3v14"/>',
  unstage: '<path d="M3 10h14"/>',
  discard: '<path d="M7 3 2 8l5 5M2 8h9a5 5 0 0 1 0 10H8"/>',
  open: '<path d="M12 3h5v5M17 3l-8 8M8 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3"/>',
  check: '<path d="m3 10 4 4L17 4"/>',
  branch: '<circle cx="5" cy="4" r="2"/><circle cx="5" cy="16" r="2"/><circle cx="15" cy="4" r="2"/><path d="M5 6v8m10-8c0 6-10 1-10 8"/>',
  refresh: '<path d="M17 9a7 7 0 1 1-2-4l2 2m0-5v5h-5"/>',
  list: '<path d="M6 5h11M6 10h11M6 15h11M2.5 5h.5m-.5 5h.5m-.5 5h.5"/>',
  tree: '<path d="M8 2h4v4H8zM2 13h5v5H2zm11 0h5v5h-5zM10 6v4M4.5 13v-3h11v3"/>',
  arrow: '<path d="m7 4 6 6-6 6"/>',
  folder: '<path fill="currentColor" d="M2 4h6l2 2h8v10H2z"/>',
  file: '<path d="M4 2h7l5 5v11H4zM11 2v5h5M7 11h6m-6 3h4"/>',
}

export function icon(name: keyof typeof icons) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 20 20')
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

type Source = 'repository.changes' | 'repository.history'
type Value<S extends Source> = NonNullable<ExtensionDataSnapshot<S>['value']>

export function panel<S extends Source>(context: ViewContext, root: HTMLElement, source: S, draw: (value: Value<S>, area: HTMLElement, english: boolean) => void) {
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = new URL('./style.css', import.meta.url).href
  const host = element('section', 'repository')
  host.dataset.gitView = source === 'repository.history' ? 'graph' : 'changes'
  const header = element('header', 'toolbar')
  const branch = element('span', 'branch-name', 'Git')
  const actions = element('div', 'actions')
  const area = element('div', 'area')
  const error = element('div', 'notice problem')
  error.setAttribute('role', 'alert')
  const notice = element('div', 'notice')
  notice.setAttribute('role', 'status')
  const english = () => context.environment.language === 'en-US'
  let subscription: Disposable | undefined
  let snapshot: ExtensionDataSnapshot<S> | undefined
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
      draw(value as Value<S>, area, en)
    }
    else {
      area.replaceChildren()
      error.textContent = ''
      actions.replaceChildren()
      notice.textContent = ''
      if (snapshot?.status === 'git_missing')
        notice.textContent = en ? 'Git not found. Install Git or select it in Settings.' : '未检测到 Git，请安装 Git 或在设置中选择 Git 程序。'
      else if (snapshot?.status === 'git_invalid')
        notice.textContent = en ? 'The configured Git executable is unavailable. Check Settings.' : '指定的 Git 程序不可用，请在设置中重新选择。'
      else if (snapshot?.status === 'ready')
        notice.textContent = en ? 'No Git repository in this folder' : '该目录不是 Git 仓库'
      else if (snapshot)
        notice.textContent = en ? 'Repository unavailable' : '无法读取此仓库'
    }
  }

  function subscribe() {
    subscription?.dispose()
    if (!context.visible || context.signal.aborted) {
      snapshot = undefined
      paint()
      return
    }
    refresh.disabled = true
    subscription = context.data.observe({ source, scope: 'bound' }, (next) => {
      refresh.disabled = false
      snapshot = next
      paint()
    })
  }

  context.onVisibilityChange(subscribe)
  context.onEnvironmentChange(paint)
  paint()
  subscribe()
  return { actions, paint, notice, error }
}
