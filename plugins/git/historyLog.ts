import type { Commit } from './commitGraph'
import type { History } from './gitTypes'
import type { ViewContext } from './lexora'
import { createCommitGraph } from './commitGraph'
import { element, icon } from './panel'

type GraphRow = ReturnType<ReturnType<typeof createCommitGraph>['append']>
const colors = ['var(--lexora-accent-solid)', '#279884', '#be7951', '#996bc0', '#518bcc']
const height = 32

function mark({ column, color, edges }: GraphRow, filtered: boolean, selected: boolean) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  if (!filtered) {
    for (const edge of edges) {
      const path = document.createElementNS(svg.namespaceURI, 'path')
      const x = 14 + edge.from * 13
      const y = 14 + edge.to * 13
      const top = edge.start === 1 ? 16 : 0
      const bottom = edge.start === -1 ? 16 : 32
      const middle = (top + bottom) / 2
      path.setAttribute('d', `M${x} ${top} C${x} ${middle} ${y} ${middle} ${y} ${bottom}`)
      path.setAttribute('stroke', colors[edge.color % colors.length]!)
      svg.append(path)
    }
  }
  const dot = document.createElementNS(svg.namespaceURI, 'circle')
  dot.setAttribute('cx', String(14 + (filtered ? 0 : column) * 13))
  dot.setAttribute('cy', '16')
  dot.setAttribute('r', selected ? '5' : '4')
  dot.setAttribute('fill', colors[color % colors.length]!)
  svg.append(dot)
  return svg
}

export function historyLog(context: ViewContext, read: (cursor: { after: string, offset: number }) => Promise<History | null>, select: (commit: Commit | undefined, reveal: boolean) => void, refresh: () => void) {
  const log = element('div', 'log')
  const content = element('div', 'content')
  const footer = element('div', 'load-more')
  footer.setAttribute('role', 'status')
  log.append(content, footer)
  const refs = element('select', 'refs')
  const search = element('label', 'search-box')
  const query = element('input', 'search-field')
  query.type = 'search'
  search.append(icon('search'), query)
  let en = false
  let head = ''
  let graph = createCommitGraph()
  const loaded = new Map<string, GraphRow>()
  let rows: GraphRow[] = []
  let selected = ''
  let last = ''
  let hasMore = false
  let loading = false
  let failed = false
  let start = -1
  let end = -1
  let generation = 0
  let date = new Intl.DateTimeFormat()
  let locale = ''

  function paint(force = false) {
    const first = Math.max(0, Math.floor(log.scrollTop / height) - 6)
    const limit = Math.min(rows.length, Math.ceil((log.scrollTop + log.clientHeight) / height) + 6)
    if (!force && first === start && end === limit)
      return
    start = first
    end = limit
    const focused = content.contains(document.activeElement) && document.activeElement !== null
    const body = document.createDocumentFragment()
    const filter = !!(query.value.trim() || refs.value)
    content.style.setProperty('--graph-width', (filter ? 28 : graph.width) + 'px')
    for (let i = first; i < limit; i++) {
      const item = rows[i]!
      const { commit } = item
      const row = element('button', 'commit')
      const current = selected === commit.id
      row.dataset.commit = commit.id
      row.style.top = i * height + 'px'
      row.setAttribute('aria-current', String(current))
      row.tabIndex = current ? 0 : -1
      row.title = commit.summary
      const summary = element('span', 'name')
      for (const label of commit.labels)
        summary.append(element('span', 'ref', label))
      summary.append(commit.summary)
      row.append(mark(item, filter, current), summary, element('span', 'author', commit.author), element('time', 'date', date.format(commit.time * 1000)), element('span', 'hash', commit.id.slice(0, 7)))
      row.onclick = () => choose(commit, true)
      row.onkeydown = (event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
          return
        event.preventDefault()
        const next = i + (event.key === 'ArrowUp' ? -1 : 1)
        if (rows[next])
          jump(rows[next]!.commit.id, false)
      }
      body.append(row)
    }
    content.replaceChildren(body)
    if (focused)
      content.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({ preventScroll: true })
  }

  function choose(commit: Commit | undefined, reveal: boolean) {
    selected = commit?.id ?? ''
    paint(true)
    select(commit, reveal)
  }

  function jump(id: string, clearFilter = true) {
    if (!loaded.has(id))
      return
    if (clearFilter && !rows.some(row => row.commit.id === id)) {
      refs.value = query.value = ''
      filter(false)
    }
    const index = rows.findIndex(row => row.commit.id === id)
    const top = index * height
    if (top < log.scrollTop || top + height > log.scrollTop + log.clientHeight)
      log.scrollTop = Math.max(0, top - log.clientHeight / 2)
    choose(rows[index]?.commit, true)
    content.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({ preventScroll: true })
  }

  function status() {
    footer.replaceChildren()
    if (loading) {
      footer.textContent = en ? 'Loading…' : '正在加载…'
    }
    else if (failed || (hasMore && rows.length * height <= log.clientHeight)) {
      const more = element('button', 'retry', failed ? (en ? 'Load failed · Retry' : '加载失败 · 重试') : (en ? 'Search earlier commits' : '搜索更早的提交'))
      more.onclick = () => void load()
      footer.append(more)
    }
    else if (!rows.length && loaded.size) {
      footer.textContent = en ? 'No matching commits' : '没有匹配的提交'
    }
  }

  function filter(reset: boolean) {
    if (reset)
      log.scrollTop = 0
    const needle = query.value.trim().toLocaleLowerCase()
    const ref = refs.value
    const ancestors = new Set<string>()
    rows = []
    for (const row of loaded.values()) {
      const { commit } = row
      if (ref) {
        if (!commit.labels.includes(ref) && !ancestors.delete(commit.id))
          continue
        for (const id of commit.parents)
          ancestors.add(id)
      }
      if (!needle || `${commit.summary}\n${commit.author}\n${commit.id}`.toLocaleLowerCase().includes(needle))
        rows.push(row)
    }
    content.style.height = rows.length * height + 'px'
    if (reset || !rows.some(row => row.commit.id === selected))
      choose(rows[0]?.commit, false)
    else
      paint(true)
    status()
  }

  function append(page: History) {
    const labels = new Set(Array.from(refs.options, option => option.value))
    for (const commit of page.commits) {
      loaded.set(commit.id, graph.append(commit))
      last = commit.id
      for (const label of commit.labels) {
        if (!labels.has(label)) {
          refs.add(new Option(label, label))
          labels.add(label)
        }
      }
    }
    hasMore = page.limited && !!page.commits.length
    filter(false)
  }

  async function load() {
    if (!hasMore || loading || !context.visible || context.signal.aborted)
      return
    const request = generation
    loading = true
    failed = false
    status()
    try {
      const page = await read({ after: last, offset: loaded.size })
      if (request !== generation || context.signal.aborted)
        return
      if (!page || page.commits.some(commit => loaded.has(commit.id))) {
        head = ''
        hasMore = false
        refresh()
        return
      }
      append(page)
    }
    catch {
      if (request === generation && context.visible)
        failed = true
    }
    finally {
      if (request === generation) {
        loading = false
        status()
      }
    }
  }

  function update(page: History, english: boolean) {
    const next = JSON.stringify(page)
    if (next === head && locale === context.environment.language)
      return false
    locale = context.environment.language
    en = english
    refs.setAttribute('aria-label', en ? 'Branches and tags' : '分支和标签')
    query.placeholder = en ? 'Search commits, authors or hashes' : '搜索提交、作者或哈希'
    query.setAttribute('aria-label', query.placeholder)
    query.title = en ? 'Filter loaded history' : '筛选已加载的提交'
    date = new Intl.DateTimeFormat(context.environment.language, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const all = en ? 'All branches' : '所有分支'
    if (next === head) {
      refs.options[0]!.text = all
      paint(true)
      status()
      return true
    }
    head = next
    generation++
    graph = createCommitGraph()
    loaded.clear()
    selected = ''
    refs.replaceChildren(new Option(all, ''))
    loading = failed = false
    log.scrollTop = 0
    append(page)
    return true
  }
  query.oninput = refs.onchange = () => filter(true)
  log.onscroll = () => {
    paint()
    if (!failed && log.scrollTop > 0 && log.scrollHeight - log.scrollTop - log.clientHeight < 6 * height)
      void load()
  }
  const resize = new ResizeObserver(() => {
    paint()
    status()
  })
  resize.observe(log)
  context.signal.addEventListener('abort', () => resize.disconnect(), { once: true })
  function invalidate() {
    head = ''
    generation++
  }
  function reset() {
    invalidate()
    query.value = ''
    refs.replaceChildren()
    loaded.clear()
    rows = []
    hasMore = loading = failed = false
    content.replaceChildren()
    footer.replaceChildren()
  }
  return { log, refs, search, jump, update, has: (id: string) => loaded.has(id), invalidate, reset }
}
