import type { GitCommand } from './gitCommand'
import type { Changes, Diff, GitWorkspace, RepositoryAction, RepositoryActionResult, RepositoryFileStatus } from './gitTypes'
import { createGitCommand, fields, MAX_CHANGES, renderDiff, validPath } from './gitCommand.ts'
import { createGitHistory } from './gitHistory.ts'

const statusArgs = ['status', '--porcelain=v2', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=dirty']
const operations = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer'].map(name => `.git/${name}`)
const hooks = ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'post-index-change', 'reference-transaction']
  .flatMap(name => [`.git/hooks/${name}`, `.git/hooks/${name}.exe`])

type Change = Changes['changes'][number] & { headId: string, indexId: string }

function code(value: string): RepositoryFileStatus {
  if (value === 'A' || value === 'D')
    return value
  return value === 'M' || value === 'T' ? 'M' : ''
}

function parseChange(entry: string): Change | null {
  if (entry.startsWith('? '))
    return { path: entry.slice(2), index: '', working: '?', headId: '', indexId: '' }
  if (entry.startsWith('u ')) {
    const match = /^u (?:\S+ ){9}(.+)$/s.exec(entry)
    return match ? { path: match[1]!, index: '', working: 'U', headId: '', indexId: '' } : null
  }
  const match = /^1 ([.MADT])([.MADT]) N\.\.\. (?:000000 |100644 |100755 ){3}([0-9a-f]+) ([0-9a-f]+) (.+)$/s.exec(entry)
  if (!match)
    return null
  return { path: match[5]!, index: code(match[1]!), working: code(match[2]!), headId: match[3]!, indexId: match[4]! }
}

async function status(git: GitCommand): Promise<Changes> {
  const { stdout, binary, truncated } = await git.run([...statusArgs, '--branch', '--no-ahead-behind'])
  if (binary)
    throw new Error('invalid_output')
  let branch = 'HEAD'
  let limited = truncated
  const byPath = new Map<string, Changes['changes'][number]>()
  for (const entry of fields(truncated ? stdout.slice(0, stdout.lastIndexOf('\0') + 1) : stdout)) {
    if (entry.startsWith('# ')) {
      if (entry.startsWith('# branch.head ') && entry !== '# branch.head (detached)')
        branch = entry.slice('# branch.head '.length)
      continue
    }
    const item = parseChange(entry)
    if (!item || (!item.working && !item.index) || !validPath(item.path)) {
      limited = true
      continue
    }
    const previous = byPath.get(item.path)
    if (!previous && byPath.size === MAX_CHANGES) {
      limited = true
      break
    }
    byPath.set(item.path, { path: item.path, index: item.index || previous?.index || '', working: item.working || previous?.working || '' })
  }
  const rows = [...byPath.values()]
  const stats = await git.stat([...byPath.keys()])
  const changes = rows.filter((_, i) => stats[i]!.kind === 'file' || stats[i]!.kind === 'missing')
  const stamp = JSON.stringify([git.root, stdout, truncated, stats.map(file => [file.kind, file.size, file.modified, file.executable])])
  return { branch, changes, limited: limited || changes.length !== rows.length, stamp }
}

async function diff(git: GitCommand, path: string, mode: 'index' | 'working'): Promise<Diff> {
  if (!validPath(path))
    throw new Error('invalid_request')
  if (!await git.available())
    return 'clean'
  const entries = fields(await git.text([...statusArgs, '--', path]))
  const change = entries.map(parseChange).find(item => item?.path === path && item[mode])
  if (!change)
    return 'clean'
  if (change.working === 'U')
    return 'conflict'
  if (mode === 'index')
    return renderDiff(await git.blob(change.headId), await git.blob(change.indexId))
  if (change.working === 'D')
    return renderDiff(await git.blob(change.indexId), { text: '' })
  const [file] = await git.stat([path])
  if (file!.kind !== 'file')
    throw new Error('invalid_request')
  return renderDiff(await git.blob(change.indexId), await git.readText(path))
}

function commitIdentity(config: string | null) {
  if (!config)
    return 'policy'
  const values = new Map<string, string>()
  for (const record of fields(config)) {
    if (record.startsWith('hook.'))
      return 'policy'
    const separator = record.indexOf('\n')
    if (separator === -1)
      values.set(record, '')
    else
      values.set(record.slice(0, separator), record.slice(separator + 1))
  }
  const sign = values.get('commit.gpgsign')
  const hookPath = values.get('core.hookspath')
  if ((sign !== undefined && !/^(false|0|off|no)$/i.test(sign)) || (hookPath !== undefined && hookPath !== '/dev/null'))
    return 'policy'
  const args: string[] = []
  for (const key of ['user.name', 'user.email', 'author.name', 'author.email', 'committer.name', 'committer.email']) {
    const value = values.get(key)
    if (value === undefined && !key.startsWith('user.'))
      continue
    if (!value?.trim() || /[\r\n]/.test(value))
      return 'identity'
    args.push('-c', `${key}=${value}`)
  }
  return args
}

async function commitIndex(git: GitCommand, state: Changes, message: string): Promise<RepositoryActionResult> {
  if (!message.trim() || message.includes('\0') || new TextEncoder().encode(message).length > 16384 || state.limited
    || !state.changes.some(row => row.index) || state.changes.some(row => row.working === 'U'))
    return 'denied'
  const paths = [...operations, ...hooks, '.git/COMMIT_EDITMSG', '.git/logs', '.git/logs/HEAD']
  if (state.branch !== 'HEAD') {
    if (!validPath(state.branch))
      return 'denied'
    paths.push(`.git/refs/heads/${state.branch}`, `.git/logs/refs/heads/${state.branch}`)
  }
  const stats = await git.stat(paths)
  if (stats.some((entry, i) => operations.includes(paths[i]!) && entry.kind !== 'missing'))
    return 'in_progress'
  if (stats.some((entry, i) => entry.kind === 'other' || (hooks.includes(paths[i]!) && entry.kind !== 'missing')))
    return 'policy'
  const identity = commitIdentity(await git.commitConfig())
  if (typeof identity === 'string')
    return identity
  await git.text([...identity, 'commit', '--quiet', '-m', message], { write: ['.git'] })
  return 'ok'
}

async function updateFiles(git: GitCommand, state: Changes, action: Exclude<RepositoryAction, { kind: 'commit' }>): Promise<RepositoryActionResult> {
  let paths: string[]
  switch (action.kind) {
    case 'stage':
    case 'unstage':
    case 'discard':
      paths = [action.path]
      break
    case 'stageMany':
    case 'unstageMany':
    case 'discardMany':
      if (state.limited || !Array.isArray(action.paths))
        return 'denied'
      paths = action.paths
      break
    default:
      return 'denied'
  }
  if (!paths.length || paths.length > MAX_CHANGES || new Set(paths).size !== paths.length)
    return 'denied'
  const stage = action.kind === 'stage' || action.kind === 'stageMany'
  const unstage = action.kind === 'unstage' || action.kind === 'unstageMany'
  const rows = new Map(state.changes.map(row => [row.path, row]))
  for (const path of paths) {
    const row = rows.get(path)
    if (!row || (stage && (!row.working || row.working === 'U')) || (unstage && !row.index)
      || (!stage && !unstage && row.working !== 'M' && row.working !== 'D'))
      return 'denied'
  }
  const args = stage ? ['add'] : unstage ? ['reset', '--quiet'] : ['restore', '--worktree']
  const write = unstage ? ['.git'] : ['.git', ...paths]
  if (paths.length === 1)
    await git.text([...args, '--', paths[0]!], { write })
  else
    await git.text([...args, '--pathspec-from-file=-', '--pathspec-file-nul'], { write, stdin: `${paths.join('\0')}\0` })
  return 'ok'
}

export function createGitClient(workspace: GitWorkspace, root = '') {
  const git = createGitCommand(workspace, root)
  let writing = false

  async function changes(): Promise<Changes | null> {
    return await git.available() ? status(git) : null
  }

  async function apply(snapshot: Changes, action: RepositoryAction): Promise<RepositoryActionResult> {
    if (writing)
      return 'denied'
    writing = true
    try {
      const state = await changes()
      if (!state || state.stamp !== snapshot.stamp)
        return 'stale'
      if (action.kind === 'commit')
        return await commitIndex(git, state, action.message)
      return await updateFiles(git, state, action)
    }
    catch (error) {
      if (error instanceof Error && error.message === 'git_missing')
        throw error
      return error instanceof Error && error.message === 'unsaved' ? 'unsaved' : 'failed'
    }
    finally {
      writing = false
    }
  }

  return { root, path: git.path, changes, ...createGitHistory(git), diff: (path: string, mode: 'index' | 'working') => diff(git, path, mode), apply }
}
