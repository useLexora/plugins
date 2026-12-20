import type { ViewContext } from './lexora'
import { commitGraph } from './commitGraph'
import { element, panel } from './panel'

const colors = ['var(--lexora-accent-solid)', '#279884', '#be7951', '#996bc0', '#518bcc']

export function render(context: ViewContext, root: HTMLElement) {
  let selected = ''
  const ui = panel(context, root, 'repository.history', (snapshot, area, en) => {
    const graph = commitGraph(snapshot.commits)
    const date = new Intl.DateTimeFormat(context.environment.language, { month: 'short', day: 'numeric', year: 'numeric' })
    const log = element('div', 'log')
    log.style.setProperty('--graph-width', graph.width + 'px')
    for (const { commit, column, color, edges } of graph.rows) {
      const row = element('button', 'commit')
      row.dataset.commit = commit.id
      row.setAttribute('aria-expanded', String(selected === commit.id))
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('width', String(graph.width))
      svg.setAttribute('height', '32')
      svg.setAttribute('aria-hidden', 'true')
      for (const edge of edges) {
        const path = document.createElementNS(svg.namespaceURI, 'path')
        const x = 14 + edge.from * 13
        const y = 14 + edge.to * 13
        path.setAttribute('d', `M${x} ${edge.start === 1 ? 16 : 0} C${x} 22 ${y} 20 ${y} ${edge.start === -1 ? 16 : 32}`)
        path.setAttribute('stroke', colors[edge.color % colors.length]!)
        svg.append(path)
      }
      const dot = document.createElementNS(svg.namespaceURI, 'circle')
      dot.setAttribute('cx', String(14 + column * 13))
      dot.setAttribute('cy', '16')
      dot.setAttribute('r', '4')
      dot.setAttribute('fill', colors[color % colors.length]!)
      svg.append(dot)
      const summary = element('span', 'name')
      for (const label of commit.labels)
        summary.append(element('span', 'ref', label))
      summary.append(commit.summary)
      row.append(svg, summary, element('span', 'author', commit.author), element('span', 'date', date.format(commit.time * 1000)), element('span', 'hash', commit.id.slice(0, 7)))
      row.onclick = () => {
        const open = selected !== commit.id
        log.querySelector('.detail')?.remove()
        log.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false')
        selected = open ? commit.id : ''
        row.setAttribute('aria-expanded', String(open))
        if (open)
          row.after(details())
      }
      log.append(row)
      if (selected === commit.id)
        log.append(details())

      function details() {
        const detail = element('div', 'detail', commit.summary)
        detail.append(element('div', 'author', commit.author + ' · ' + date.format(commit.time * 1000)))
        detail.append(element('div', 'hash', commit.id))
        for (const parent of commit.parents)
          detail.append(element('div', 'hash', '↳ ' + parent))
        return detail
      }
    }
    area.replaceChildren(log)
    if (!graph.rows.length)
      ui.notice.textContent = en ? 'No commits yet' : '暂无提交'
    else if (snapshot.limited)
      ui.notice.textContent = en ? 'Showing the latest 200 commits' : '仅显示最近 200 条提交'
  })
}
