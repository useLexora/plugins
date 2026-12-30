import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChangeOpener } from '../plugins/git/changes.ts'
import { createCommitGraph } from '../plugins/git/commitGraph.ts'
import { discardPaths, fileRows, gitChangeRows, selectionPaths } from '../plugins/git/gitChangeRows.ts'

test('opening a change sends a fresh snapshot for the same key and preserves the other mode', async () => {
  const delivered = []
  const context = {
    visible: true,
    signal: new AbortController().signal,
    onVisibilityChange() {},
    workspace: {
      async openDiff(item) {
        delivered.push(item)
        return true
      },
    },
  }
  let working = 'one'
  const git = {
    path: path => path,
    async diff(path, mode) {
      return mode === 'index' ? 'binary' : { before: path, after: working }
    },
  }
  const open = createChangeOpener(context, () => git)
  assert.equal(await open('a', 'working', 'Changes'), true)
  working = 'two'
  assert.equal(await open('a', 'working', 'Changes'), true)
  assert.equal(await open('a', 'index', 'Staged'), true)
  assert.deepEqual(delivered, [
    { key: 'working', path: 'a', label: 'Changes', result: { before: 'a', after: 'one' } },
    { key: 'working', path: 'a', label: 'Changes', result: { before: 'a', after: 'two' } },
    { key: 'index', path: 'a', label: 'Staged', result: 'binary' },
  ])
})

test('a superseded, hidden or disposed change cannot open late or overwrite a newer selection', async () => {
  const controller = new AbortController()
  const delivered = []
  const oldDiff = Promise.withResolvers()
  const hiddenDiff = Promise.withResolvers()
  const opening = Promise.withResolvers()
  const started = Promise.withResolvers()
  let visibility
  const context = {
    visible: true,
    signal: controller.signal,
    onVisibilityChange(listener) { visibility = listener },
    workspace: {
      async openFile(path) {
        delivered.push(path)
        return true
      },
      async openDiff(item) {
        delivered.push(item.path)
        started.resolve()
        return opening.promise
      },
    },
  }
  const git = {
    path: path => path,
    async diff(path) {
      return path === 'old' ? oldDiff.promise : path === 'hidden' ? hiddenDiff.promise : 'clean'
    },
  }
  const open = createChangeOpener(context, () => git)
  const old = open('old', 'working', 'Changes')
  const newer = open('new', 'index', 'Staged')
  await started.promise
  oldDiff.resolve('binary')
  assert.equal(await old, undefined)
  assert.equal(await open('file', 'preview', ''), true)
  opening.resolve(false)
  assert.equal(await newer, undefined)
  const hidden = open('hidden', 'working', 'Changes')
  context.visible = false
  visibility(false)
  context.visible = true
  visibility(true)
  hiddenDiff.resolve('binary')
  assert.equal(await hidden, undefined)
  const closing = open('closing', 'working', 'Changes')
  controller.abort()
  assert.equal(await closing, undefined)
  assert.deepEqual(delivered, ['new', 'file'])
})

test('switching repositories ignores late diffs and keeps the full workspace-relative file path', async () => {
  const diff = Promise.withResolvers()
  let git = { path: path => 'a/' + path, diff: () => diff.promise }
  const opened = []
  const context = {
    visible: true, signal: new AbortController().signal, onVisibilityChange() {},
    workspace: {
      async openFile(path) { opened.push(path); return true },
      async openDiff({ path }) { opened.push(path); return true },
    },
  }
  const open = createChangeOpener(context, () => git)
  const pending = open('README', 'working', 'Changes')
  git = { path: path => 'b/' + path, diff: async () => 'binary' }
  await open('README', 'working', 'Changes')
  await open('other', 'preview', '')
  diff.resolve('binary')
  assert.equal(await pending, undefined)
  assert.deepEqual(opened, ['b/README', 'b/other'])
})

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

test('batch scopes include folded descendants but not similarly named folders or the other group', () => {
  const files = [
    { path: 'src/ui/one.ts', index: 'M', working: 'M' },
    { path: 'src/ui/panels/two.ts', index: '', working: '?' },
    { path: 'src/ui-old/three.ts', index: 'D', working: '' },
    { path: 'src/ui/four.ts', index: 'A', working: '' },
    { path: 'conflict', index: '', working: 'U' },
  ]
  assert.deepEqual(discardPaths(files, 'src/ui'), ['src/ui/one.ts'])
  assert.deepEqual(discardPaths(files, ''), ['src/ui/one.ts'])
  assert.deepEqual(selectionPaths(files, 'index', 'src/ui'), ['src/ui/one.ts', 'src/ui/four.ts'])
  assert.deepEqual(selectionPaths(files, 'working', 'src/ui'), ['src/ui/one.ts', 'src/ui/panels/two.ts'])
  assert.deepEqual(selectionPaths(files, 'working', ''), ['src/ui/one.ts', 'src/ui/panels/two.ts'])
  const rows = fileRows([{ path: 'src/ui/one.ts', additions: 3, deletions: 0 }], 'history', true, new Set())
  assert.equal(rows[0].name, 'src/ui')
  assert.equal(rows[1].file.additions, 3)
})

test('merge edges and lane colors stay connected across history pages', () => {
  const graph = createCommitGraph()
  const first = [
    { id: 'merge', parents: ['left', 'right'] },
    { id: 'right', parents: ['base'] },
  ].map(commit => graph.append(commit))
  const second = [
    { id: 'left', parents: ['base'] },
    { id: 'base', parents: [] },
  ].map(commit => graph.append(commit))
  const rows = [...first, ...second]
  const targets = rows.map(row => row.edges.filter(edge => edge.start === 1).map(edge => edge.to))
  assert.deepEqual(targets, [[0, 1], [1], [0], []])
  assert.deepEqual(rows.map(row => row.column), [0, 1, 0, 0])
  assert.equal(rows[0].color, rows[2].color)
  assert.equal(rows[1].color, rows[3].color)
})
