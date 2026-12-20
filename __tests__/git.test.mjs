import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commitGraph } from '../plugins/git/commitGraph.ts'
import { gitChangeRows } from '../plugins/git/gitChangeRows.ts'

test('staged and working files have separate folders, counts and fold state in both layouts', () => {
  const files = [
    { path: 'src/models/a.ts', index: 'A', working: 'M' },
    { path: 'src/models/b.ts', index: '', working: 'D' },
  ]
  const tree = gitChangeRows(files, true, new Set(['index:d:src/models']))
  assert.deepEqual(tree.filter(row => row.kind === 'group').map(row => [row.group, row.count]), [['index', 1], ['working', 2]])
  assert.deepEqual(tree.filter(row => row.kind === 'folder').map(row => row.name), ['src/models', 'src/models'])
  assert.deepEqual(tree.filter(row => row.kind === 'file').map(row => [row.name, row.status, row.deleted]), [['a.ts', 'M', false], ['b.ts', 'D', true]])
  const list = gitChangeRows(files, false, new Set())
  assert.deepEqual(list.map(row => row.kind === 'file' ? row.path : row.key), ['index', 'src/models/a.ts', 'working', 'src/models/a.ts', 'src/models/b.ts'])
})

test('merge lanes converge at a shared parent and stop at the history limit', () => {
  const graph = commitGraph([
    { id: 'merge', parents: ['left', 'right'] },
    { id: 'right', parents: ['base'] },
    { id: 'left', parents: ['base'] },
    { id: 'base', parents: ['outside'] },
  ])
  const targets = graph.rows.map(row => row.edges.filter(edge => edge.start === 1).map(edge => edge.to))
  assert.deepEqual(targets, [[0, 1], [1], [0], []])
  assert.deepEqual(graph.rows.map(row => row.column), [0, 1, 0, 0])
})
