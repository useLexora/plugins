import assert from 'node:assert/strict'
import { isUtf8 } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { createGitClient } from '../plugins/git/gitClient.ts'
import { discoverRepositories } from '../plugins/git/gitRepositories.ts'

const limit = 2 * 1024 * 1024

function repository(t, withIdentity = true) {
  const home = mkdtempSync(join(tmpdir(), 'lexora-git-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, 'work')
  mkdirSync(cwd)
  const file = path => join(cwd, path)
  function write(path, data) {
    mkdirSync(dirname(file(path)), { recursive: true })
    writeFileSync(file(path), data)
  }
  function exec(args, stdin, env = { GIT_CONFIG_NOSYSTEM: '1' }) {
    const result = spawnSync('git', args, {
      cwd,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, GIT_CONFIG_SYSTEM: join(home, 'system.gitconfig'), ...env },
      input: stdin,
      maxBuffer: limit * 2,
    })
    if (result.error)
      throw result.error
    return result
  }
  function git(...args) {
    const result = exec(args)
    assert.equal(result.status, 0, result.stderr.toString())
    return result.stdout.toString()
  }
  git('init', '-q', '--initial-branch=main')
  git('config', 'core.autocrlf', 'false')
  if (withIdentity) {
    git('config', 'user.name', 'Fixture')
    git('config', 'user.email', 'fixture@example.invalid')
  }
  const writes = []
  const unsaved = new Set()
  const workspace = {
    async run(program, args, options) {
      assert.equal(program, 'git')
      if (options.write) {
        if (options.write.some(path => unsaved.has(path)))
          throw new Error('unsaved')
        writes.push(options.write)
      }
      const { status, stdout, stderr } = exec(args, options.stdin, options.env)
      const bytes = stdout.subarray(0, limit)
      return { code: status, stdout: bytes.toString(), stderr: stderr.toString(), binary: !isUtf8(bytes), truncated: stdout.length > limit }
    },
    async listDirectories(parent, cursor) {
      const dirs = readdirSync(file(parent), { withFileTypes: true }).filter(dir => dir.isDirectory()).map(dir => parent ? `${parent}/${dir.name}` : dir.name)
      const start = cursor ? dirs.indexOf(cursor) + 1 : 0
      const paths = dirs.slice(start, start + 4)
      return { paths, nextCursor: start + 4 < dirs.length ? paths.at(-1) : null }
    },
    async stat(paths) {
      return paths.map((path) => {
        const info = lstatSync(file(path), { bigint: true, throwIfNoEntry: false })
        if (!info)
          return { kind: 'missing', size: 0, modified: '', executable: false }
        const kind = info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other'
        return { kind, size: Number(info.size), modified: String(info.mtimeNs), executable: !!(info.mode & 0o111n) }
      })
    },
    async readText(path) {
      const bytes = readFileSync(file(path))
      if (bytes.length > limit)
        return 'large'
      return isUtf8(bytes) ? { text: bytes.toString() } : 'binary'
    },
  }
  const client = createGitClient(workspace)
  const apply = async action => client.apply(await client.changes(), action)
  const head = () => git('rev-parse', 'HEAD').trim()
  return { client, apply, workspace, file, write, exec, git, head, writes, unsaved }
}

test('unborn, absent and unsupported repositories are distinct from a missing program', async (t) => {
  const { client, workspace, file, write } = repository(t)
  assert.deepEqual(await client.history(), { branch: 'main', commits: [], limited: false })
  const empty = await client.changes()
  assert.equal(empty.branch, 'main')
  assert.deepEqual(empty.changes, [])
  const missing = createGitClient({ ...workspace, run: async () => ({ code: -1 }) })
  await assert.rejects(missing.history(), /git_missing/)
  await assert.rejects(missing.apply(empty, { kind: 'stage', path: 'x' }), /git_missing/)
  rmSync(file('.git'), { recursive: true })
  assert.equal(await client.changes(), null)
  assert.equal(await client.history(), null)
  assert.equal(await client.diff('x', 'working'), 'clean')
  write('.git', 'gitdir: ../elsewhere\n')
  await assert.rejects(client.changes(), /unsupported_repository/)
})

test('discovers ten sibling repositories without invoking git and only scans deeper on request', async (t) => {
  const { git, file, workspace } = repository(t)
  rmSync(file('.git'), { recursive: true })
  const siblings = Array.from({ length: 10 }, (_, i) => `project ${i}`)
  for (const path of [...siblings, 'team/more', 'node_modules/dependency', 'project 1/nested'])
    git('init', '-q', path)
  const reader = { ...workspace, run: () => assert.fail('Discovery must not spawn programs') }
  const first = await discoverRepositories(reader, false, () => true)
  assert.deepEqual(first.roots, siblings)
  assert.equal(first.limited, false)
  assert.deepEqual((await discoverRepositories(reader, true, () => true)).roots, [...siblings, 'team/more'])
  assert.equal(await discoverRepositories(reader, false, () => false), undefined)
  git('init', '-q')
  assert.deepEqual((await discoverRepositories(reader, false, () => true)).roots, ['', ...siblings])
})

test('same-named paths, writes, index restores, history and stale snapshots stay within the selected repository', async (t) => {
  const { workspace, git, file, write, unsaved, writes } = repository(t)
  const roots = ['team/one', 'team/two']
  for (const root of roots) {
    git('init', '-q', '--initial-branch=main', root)
    const run = (...args) => git('-C', root, ...args)
    run('config', 'user.name', 'Fixture')
    run('config', 'user.email', 'fixture@example.invalid')
    write(`${root}/common`, `${root}\n`)
    write(`${root}/gone`, 'old\n')
    run('add', 'common', 'gone')
    run('commit', '-qm', root)
    write(`${root}/common`, 'staged\n')
    run('add', 'common')
    write(`${root}/common`, 'current\n')
    rmSync(file(`${root}/gone`))
    write(`${root}/new`, 'untracked\n')
  }
  const [one, two] = roots.map(root => createGitClient(workspace, root))
  const state = await one.changes()
  assert.deepEqual(await one.diff('common', 'working'), { before: 'staged\n', after: 'current\n' })
  const action = { kind: 'discardMany', paths: ['common', 'gone'] }
  assert.equal(await two.apply(state, action), 'stale')
  assert.equal(await one.apply(state, { ...action, paths: ['common', 'new'] }), 'denied')
  unsaved.add('team/one/common')
  assert.equal(await one.apply(state, action), 'unsaved')
  unsaved.clear()
  assert.equal(await one.apply(state, action), 'ok')
  assert.deepEqual(writes, [['team/one/.git', 'team/one/common', 'team/one/gone']])
  assert.equal(readFileSync(file('team/one/common'), 'utf8'), 'staged\n')
  assert.equal(readFileSync(file('team/one/gone'), 'utf8'), 'old\n')
  assert.equal(readFileSync(file('team/one/new'), 'utf8'), 'untracked\n')
  assert.equal(readFileSync(file('team/two/common'), 'utf8'), 'current\n')
  assert.equal(git('-C', roots[0], 'show', ':common'), 'staged\n')
  assert.equal(await one.apply(await one.changes(), { kind: 'commit', message: 'only one' }), 'ok')
  const head = (await one.history()).commits[0]
  assert.equal(head.summary, 'only one')
  assert.equal((await two.history()).commits[0].summary, 'team/two')
  assert.deepEqual(await one.commitDiff(head.id, 'common'), { before: 'team/one\n', after: 'staged\n' })
  assert.throws(() => createGitClient(workspace, '../outside'), /invalid_request/)
})

test('topological history paginates at 200 and rejects a moved or malformed anchor', async (t) => {
  const { client, git, exec } = repository(t)
  const commits = Array.from({ length: 205 }, (_, i) => {
    const message = `entry ${i}`
    return `commit refs/heads/main\ncommitter Fixture <fixture@example.invalid> ${1700000000 + i} +0000\ndata ${message.length}\n${message}\n\n`
  })
  const imported = exec(['fast-import', '--quiet'], commits.join(''))
  assert.equal(imported.status, 0, imported.stderr.toString())
  git('tag', 'release')
  const first = await client.history()
  assert.equal(first.commits.length, 200)
  assert.equal(first.limited, true)
  assert.deepEqual(new Set(first.commits[0].labels), new Set(['release', 'main']))
  assert.equal(first.commits[0].summary, 'entry 204')
  assert.equal(first.commits[0].time, 1700000204)
  assert.equal(first.commits[0].author, 'Fixture')
  const cursor = { offset: 200, after: first.commits.at(-1).id }
  const last = await client.history(cursor)
  assert.equal(last.limited, false)
  assert.equal(last.commits.length, 5)
  assert.deepEqual([...first.commits, ...last.commits].map(item => item.id), git('rev-list', 'main').trim().split('\n'))
  assert.equal(await client.history({ ...cursor, offset: 0 }), null)
  assert.equal(await client.history({ ...cursor, after: 'HEAD' }), null)
  git('commit', '--allow-empty', '-m', 'moved')
  assert.equal(await client.history(cursor), null)
})

test('root, first-parent merge and detached-only commits expose only reachable file changes', async (t) => {
  const { client, git, head, write, file } = repository(t)
  const path = process.platform === 'win32' ? 'src/file.txt' : 'src/space \tand\nline.txt'
  write(path, 'base\n')
  write('gone', 'delete\n')
  git('add', '--all')
  git('commit', '-m', 'root', '-m', 'body')
  const root = head()
  const detail = await client.commit(root)
  assert.equal(detail.message, 'root\n\nbody')
  assert.deepEqual(detail.files.find(item => item.path === path), { path, status: 'A', additions: 1, deletions: 0 })
  assert.deepEqual(await client.commitDiff(root, path), { before: '', after: 'base\n' })
  git('switch', '-c', 'topic')
  write(path, 'side\nsecond\n')
  rmSync(file('gone'))
  git('commit', '-am', 'other side')
  const side = head()
  git('switch', 'main')
  write('main-only', 'main\n')
  git('add', 'main-only')
  git('commit', '-m', 'first parent')
  const first = head()
  git('merge', '--no-ff', '-m', 'join', 'topic')
  const merge = head()
  assert.deepEqual((await client.history()).commits[0].parents, [first, side])
  assert.deepEqual((await client.commit(merge)).files, [
    { path: 'gone', status: 'D', additions: 0, deletions: 1 },
    { path, status: 'M', additions: 2, deletions: 1 },
  ])
  assert.deepEqual(await client.commitDiff(merge, path), { before: 'base\n', after: 'side\nsecond\n' })
  assert.deepEqual(await client.commitDiff(merge, 'gone'), { before: 'delete\n', after: '' })
  await assert.rejects(client.commitDiff(merge, 'main-only'), /invalid_request/)
  await assert.rejects(client.commitDiff(merge, '../gone'), /invalid_request/)
  await assert.rejects(client.commit('HEAD'), /invalid_request/)
  git('switch', '--detach', root)
  git('commit', '--allow-empty', '-m', 'detached')
  const detached = head()
  const history = await client.history()
  assert.equal(history.branch, 'HEAD')
  assert.ok(history.commits.some(commit => commit.id === detached))
  assert.deepEqual((await client.commit(detached)).files, [])
  git('switch', 'main')
  await assert.rejects(client.commit(detached), /git_failed/)
})

test('literal batch staging rechecks the snapshot, rejects unsafe sets and preserves unsaved work', async (t) => {
  const { client, git, file, write, writes, unsaved } = repository(t)
  const paths = ['-dash', process.platform === 'win32' ? 'a[1]' : ':(glob)*', '深层/空 格']
  for (const path of [...paths, 'untouched'])
    write(path, 'one')
  const initial = await client.changes()
  assert.equal(initial.limited, false)
  const stage = { kind: 'stageMany', paths }
  assert.equal(await client.apply(initial, { kind: 'stageMany', paths: [paths[0], paths[0]] }), 'denied')
  assert.equal(await client.apply(initial, { kind: 'stageMany', paths: [paths[0], '../outside'] }), 'denied')
  assert.equal(await client.apply(initial, { kind: 'discard', path: 'untouched' }), 'denied')
  write(paths[0], 'two')
  utimesSync(file(paths[0]), 1400000000, 1400000000)
  assert.equal(await client.apply(initial, stage), 'stale')
  const current = await client.changes()
  unsaved.add(paths[1])
  assert.equal(await client.apply(current, stage), 'unsaved')
  assert.equal(git('ls-files', '-z'), '')
  unsaved.clear()
  assert.equal(await client.apply(current, stage), 'ok')
  assert.equal(await client.apply(current, stage), 'stale')
  assert.deepEqual(new Set(git('ls-files', '-z').split('\0').filter(Boolean)), new Set(paths))
  unsaved.add(paths[1])
  assert.equal(await client.apply(await client.changes(), { kind: 'unstageMany', paths }), 'ok')
  assert.equal(git('ls-files', '-z'), '')
  assert.deepEqual(writes, [['.git', ...paths], ['.git']])
})

test('index and worktree diffs, commit, unstage and discard use the correct file versions', async (t) => {
  const { client, apply, git, file, write, writes, unsaved } = repository(t)
  const path = 'partial.txt'
  write(path, 'base\n')
  assert.deepEqual(await client.diff(path, 'working'), { before: '', after: 'base\n' })
  assert.equal(await apply({ kind: 'stage', path }), 'ok')
  assert.equal(await apply({ kind: 'commit', message: 'initial' }), 'ok')
  assert.equal(await client.diff(path, 'index'), 'clean')
  write(path, 'staged\n')
  assert.equal(await apply({ kind: 'stage', path }), 'ok')
  write(path, 'working\n')
  assert.deepEqual((await client.changes()).changes, [{ path, index: 'M', working: 'M' }])
  assert.deepEqual(await client.diff(path, 'index'), { before: 'base\n', after: 'staged\n' })
  assert.deepEqual(await client.diff(path, 'working'), { before: 'staged\n', after: 'working\n' })
  unsaved.add(path)
  assert.equal(await apply({ kind: 'discard', path }), 'unsaved')
  assert.equal(await apply({ kind: 'commit', message: 'partial\n\nbody' }), 'ok')
  assert.deepEqual(writes.at(-1), ['.git'])
  assert.equal(git('show', 'HEAD:partial.txt'), 'staged\n')
  assert.equal(readFileSync(file(path), 'utf8'), 'working\n')
  unsaved.clear()
  assert.equal(await apply({ kind: 'discard', path }), 'ok')
  assert.deepEqual(writes.at(-1), ['.git', path])
  assert.equal(readFileSync(file(path), 'utf8'), 'staged\n')
  rmSync(file(path))
  assert.deepEqual(await client.diff(path, 'working'), { before: 'staged\n', after: '' })
  assert.equal(await apply({ kind: 'stage', path }), 'ok')
  assert.deepEqual(await client.diff(path, 'index'), { before: 'staged\n', after: '' })
  write(path, 'replacement\n')
  assert.deepEqual((await client.changes()).changes, [{ path, index: 'D', working: '?' }])
  assert.deepEqual(await client.diff(path, 'working'), { before: '', after: 'replacement\n' })
  assert.equal(await apply({ kind: 'discard', path }), 'denied')
  assert.equal(await apply({ kind: 'unstage', path }), 'ok')
  assert.deepEqual(writes.at(-1), ['.git'])
  assert.equal(readFileSync(file(path), 'utf8'), 'replacement\n')
  rmSync(file(path))
  assert.equal(await apply({ kind: 'discard', path }), 'ok')
  assert.equal(await client.diff(path, 'working'), 'clean')
})

test('NUL, invalid UTF-8, oversized and equal content are never rendered as text diffs', async (t) => {
  const { client, git, write, head } = repository(t)
  write('nul', 'a\0b')
  write('invalid', Buffer.from([0xff]))
  write('empty', '')
  write('large', Buffer.alloc(limit + 1, 'x'))
  const expected = { nul: 'binary', invalid: 'binary', empty: 'identical', large: 'large' }
  for (const [path, result] of Object.entries(expected))
    assert.equal(await client.diff(path, 'working'), result)
  git('add', '--all')
  for (const [path, result] of Object.entries(expected))
    assert.equal(await client.diff(path, 'index'), result)
  git('commit', '-m', 'mixed')
  const id = head()
  for (const [path, result] of Object.entries(expected))
    assert.equal(await client.commitDiff(id, path), result)
  const binary = (await client.commit(id)).files.find(item => item.path === 'nul')
  assert.deepEqual(binary, { path: 'nul', status: 'A', additions: null, deletions: null })
})

test('commit respects identity, signing, hooks and in-progress policy before writing', async (t) => {
  const { client, git, write, file, writes } = repository(t, false)
  write('a', 'text')
  git('add', 'a')
  const snapshot = await client.changes()
  const commit = (message = 'approved') => client.apply(snapshot, { kind: 'commit', message })
  assert.equal(await commit('   '), 'denied')
  assert.equal(await commit('nul\0message'), 'denied')
  assert.equal(await commit('字'.repeat(6000)), 'denied')
  assert.equal(await commit(), 'identity')
  write('../system.gitconfig', '[commit]\n  gpgsign = true\n')
  assert.equal(await commit(), 'policy')
  rmSync(file('../system.gitconfig'))
  git('config', '--global', 'user.name', 'Global Fixture')
  git('config', '--global', 'user.email', 'global@example.invalid')
  git('config', '--global', 'commit.gpgsign', 'true')
  assert.equal(await commit(), 'policy')
  git('config', 'commit.gpgsign', 'off')
  git('config', 'core.hooksPath', 'hooks')
  assert.equal(await commit(), 'policy')
  git('config', '--unset', 'core.hooksPath')
  write('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n')
  assert.equal(await commit(), 'policy')
  if (process.platform !== 'win32') {
    chmodSync(file('.git/hooks/pre-commit'), 0o755)
    assert.equal(await commit(), 'policy')
  }
  rmSync(file('.git/hooks/pre-commit'))
  write('.git/hooks/commit-msg.exe', 'fixture')
  assert.equal(await commit(), 'policy')
  rmSync(file('.git/hooks/commit-msg.exe'))
  write('.git/CHERRY_PICK_HEAD', `${'0'.repeat(40)}\n`)
  assert.equal(await commit(), 'in_progress')
  rmSync(file('.git/CHERRY_PICK_HEAD'))
  assert.deepEqual(writes, [])
  assert.equal(await commit(), 'ok')
  assert.equal(git('log', '-1', '--format=%an <%ae>'), 'Global Fixture <global@example.invalid>\n')
})

test('gitdir includes select the effective identity and never silently bypass signing', async (t) => {
  const { client, exec, git, write, writes } = repository(t, false)
  write('a', 'text')
  git('add', 'a')
  git('config', '--global', 'user.name', 'Base')
  git('config', '--global', 'user.email', 'base@example.invalid')
  const dir = git('rev-parse', '--absolute-git-dir').trim()
  git('config', '--global', `includeIf.gitdir:${dir}.path`, '~/work.inc')
  git('config', '--global', `includeIf.gitdir:${dir}-other.path`, '~/other.inc')
  write('../other.inc', '[commit]\n  gpgsign = true\n')
  const work = '[user]\n  email = work@example.invalid\n'
  write('../work.inc', `${work}[commit]\n  gpgsign = true\n`)
  assert.equal(git('config', '--get', 'user.email').trim(), 'work@example.invalid')
  assert.equal(git('config', '--bool', '--get', 'commit.gpgsign').trim(), 'true')
  const snapshot = await client.changes()
  const commit = () => client.apply(snapshot, { kind: 'commit', message: 'work' })
  assert.equal(await commit(), 'policy')
  write('../work.inc', '[broken\n')
  assert.equal(await commit(), 'policy')
  assert.deepEqual(writes, [])
  write('../work.inc', work)
  assert.equal(exec(['rev-parse', '--verify', '--quiet', 'HEAD']).status, 1)
  assert.equal(await commit(), 'ok')
  assert.equal(git('log', '-1', '--format=%ae %ce'), 'work@example.invalid work@example.invalid\n')
})

test('plain includes protect custom hooks and project identity without enabling filters', async (t) => {
  const { apply, git, write, writes } = repository(t, false)
  git('config', '--global', 'include.path', '~/profile.inc')
  const profile = `[user]
  name = Work
  email = work@example.invalid
[author]
  email = author@example.invalid
[committer]
  name = Committer
[filter "demo"]
  clean = echo filtered
  required = true
`
  write('../profile.inc', profile)
  write('.gitattributes', 'a filter=demo\n')
  write('a', 'original\n')
  assert.equal(await apply({ kind: 'stage', path: 'a' }), 'ok')
  assert.equal(git('show', ':a'), 'original\n')
  const commit = () => apply({ kind: 'commit', message: 'work' })
  for (const policy of ['[core]\n  hooksPath = hooks', '[hook "example"]\n  event = pre-commit\n  command = false', '[commit]\n  gpgsign']) {
    write('../profile.inc', profile + policy + '\n')
    assert.equal(await commit(), 'policy')
  }
  assert.deepEqual(writes, [['.git', 'a']])
  write('../profile.inc', profile)
  assert.equal(await commit(), 'ok')
  assert.equal(git('log', '-1', '--format=%an <%ae> %cn <%ce>'), 'Work <author@example.invalid> Committer <work@example.invalid>\n')
  assert.equal(git('show', 'HEAD:a'), 'original\n')
})

test('unsafe local configuration, external object stores and special files are not followed', async (t) => {
  const { client, git, write, file } = repository(t)
  const config = readFileSync(file('.git/config'))
  for (const key of ['filter.demo.clean', 'hook.demo.command', 'include.path', 'includeIf.gitdir:elsewhere.path', 'core.worktree', 'extensions.worktreeConfig']) {
    git('config', '--file', '.git/config', key, key === 'extensions.worktreeConfig' ? 'true' : 'elsewhere')
    await assert.rejects(client.changes(), /unsupported_repository/)
    write('.git/config', config)
  }
  write('.git/objects/info/alternates', '../other\n')
  await assert.rejects(client.history(), /unsupported_repository/)
  rmSync(file('.git/objects/info/alternates'))
  await assert.rejects(client.diff('.git/config', 'working'), /invalid_request/)
  if (process.platform !== 'win32') {
    symlinkSync('.git/config', file('link'))
    const state = await client.changes()
    assert.equal(state.limited, true)
    assert.deepEqual(state.changes, [])
    assert.equal(await client.apply(state, { kind: 'stage', path: 'link' }), 'denied')
    await assert.rejects(client.diff('link', 'working'), /invalid_request/)
  }
})

test('merge conflicts cannot be staged or discarded as ordinary changes', async (t) => {
  const { client, exec, git, write } = repository(t)
  write('a', 'base\n')
  git('add', 'a')
  git('commit', '-m', 'base')
  git('switch', '-c', 'other')
  write('a', 'other\n')
  git('commit', '-am', 'other')
  git('switch', 'main')
  write('a', 'main\n')
  git('commit', '-am', 'main')
  assert.equal(exec(['merge', 'other']).status, 1)
  const state = await client.changes()
  assert.deepEqual(state.changes, [{ path: 'a', index: '', working: 'U' }])
  assert.equal(await client.diff('a', 'working'), 'conflict')
  assert.equal(await client.apply(state, { kind: 'stage', path: 'a' }), 'denied')
  assert.equal(await client.apply(state, { kind: 'discard', path: 'a' }), 'denied')
})

test('500-file limits prevent incomplete batches and commits; history reports truncation', async (t) => {
  const { client, write, git, exec, head } = repository(t)
  for (let i = 0; i < 501; i++)
    write(`file-${i}`, 'x')
  const state = await client.changes()
  assert.equal(state.changes.length, 500)
  assert.equal(state.limited, true)
  assert.equal(await client.apply(state, { kind: 'stageMany', paths: ['file-0'] }), 'denied')
  assert.equal(await client.apply(state, { kind: 'stage', path: 'file-0' }), 'ok')
  assert.equal(await client.apply(await client.changes(), { kind: 'commit', message: 'partial' }), 'denied')
  git('add', '--all')
  const result = exec(['commit', '-F', '-'], '界'.repeat(65537))
  assert.equal(result.status, 0, result.stderr.toString())
  const detail = await client.commit(head())
  assert.equal(detail.files.length, 500)
  assert.equal(detail.message.length, 65536)
  assert.equal(detail.limited, true)
})
