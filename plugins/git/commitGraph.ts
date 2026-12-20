import type { ExtensionDataSnapshot } from './lexora'

type Commit = NonNullable<ExtensionDataSnapshot<'repository.history'>['value']>['commits'][number]
interface Lane { id: string, color: number }

export function commitGraph(commits: readonly Commit[]) {
  const visible = new Set(commits.map(item => item.id))
  let lanes: Lane[] = []
  let color = 0
  let width = 1
  const rows = commits.map((commit) => {
    const parents = commit.parents.filter(id => visible.has(id))
    const active = lanes.find(lane => lane.id === commit.id) ?? { id: commit.id, color: color++ }
    const column = lanes.includes(active) ? lanes.indexOf(active) : lanes.length
    const next = lanes.filter(lane => lane !== active)
    let insert = column
    for (const [index, parent] of parents.entries()) {
      if (!next.some(lane => lane.id === parent))
        next.splice(insert++, 0, { id: parent, color: index ? color++ : active.color })
    }
    const edges = lanes.filter(lane => lane !== active).map(lane => ({
      from: lanes.indexOf(lane),
      to: next.indexOf(lane),
      color: lane.color,
      start: 0,
    }))
    if (lanes.includes(active))
      edges.push({ from: column, to: column, color: active.color, start: -1 })
    for (const parent of parents) {
      const to = next.findIndex(lane => lane.id === parent)
      edges.push({ from: column, to, color: next[to]!.color, start: 1 })
    }
    width = Math.max(width, column + 1, next.length)
    lanes = next
    return { commit, column, color: active.color, edges }
  })
  return { rows, width: width * 13 + 15 }
}
