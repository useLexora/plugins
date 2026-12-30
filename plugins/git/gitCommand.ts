import type { Diff, GitWorkspace } from './gitTypes'

export const MAX_CHANGES = 500
const flags = ['--no-pager', '--no-optional-locks', '--literal-pathspecs', '--no-replace-objects', '--git-dir=.git', '--work-tree=.']
const config = [
  '-c', 'core.fsmonitor=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'maintenance.auto=false',
  '-c', 'gc.auto=0',
  '-c', 'status.submoduleSummary=false',
]
const environment = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_NO_LAZY_FETCH: '1',
  GIT_ALLOW_PROTOCOL: '',
}
const external = ['.git/commondir', '.git/objects/info/alternates', '.git/objects/info/http-alternates']
const metadata = [
  '.git/HEAD', '.git/objects', '.git/refs', '.git/config', '.git/index', '.git/packed-refs',
  '.git/shallow', '.git/info', '.git/objects/pack', '.git/objects/info', ...external,
]

export function validPath(path: string) {
  return !!path && !/[\\\0]/.test(path) && !/^[a-z]:/i.test(path) && new TextEncoder().encode(path).length <= 4096
    && path.split('/').every(part => part && part !== '..' && part !== '.' && part.toLowerCase() !== '.git')
}

export function validId(id: string) {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id)
}

export function fields(text: string) {
  if (!text)
    return []
  if (!text.endsWith('\0'))
    throw new Error('invalid_output')
  return text.slice(0, -1).split('\0')
}

type Content = Awaited<ReturnType<GitWorkspace['readText']>>
export function renderDiff(before: Content, after: Content): Diff {
  if (before === 'large' || after === 'large')
    return 'large'
  if (before === 'binary' || after === 'binary' || before.text.includes('\0') || after.text.includes('\0'))
    return 'binary'
  return before.text === after.text ? 'identical' : { before: before.text, after: after.text }
}

type Write = { write: string[], stdin?: string }

export function createGitCommand(workspace: GitWorkspace, root = '') {
  if (root && !validPath(root))
    throw new Error('invalid_request')
  const base = root ? ['-C', root, ...flags] : flags
  const path = (relative: string) => root ? `${root}/${relative}` : relative

  async function run(args: string[], options?: Write) {
    const env = { ...environment, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
    const result = await workspace.run('git', [...base, ...config, ...args], {
      ...options, env, ...(options && { write: options.write.map(path) }),
    })
    if (result.code === -1)
      throw new Error('git_missing')
    if (result.code !== 0)
      throw new Error('git_failed')
    return result
  }

  async function text(args: string[], options?: Write) {
    const result = await run(args, options)
    if (result.binary || result.truncated)
      throw new Error('invalid_output')
    return result.stdout
  }

  async function stat(paths: string[]) {
    if (!paths.length)
      return []
    const entries = await workspace.stat(paths.map(path))
    if (entries.length !== paths.length)
      throw new Error('invalid_output')
    return entries
  }

  async function available() {
    const [root] = await stat(['.git'])
    if (root!.kind === 'missing')
      return false
    if (root!.kind !== 'directory')
      throw new Error('unsupported_repository')
    const entries = await stat(metadata)
    if (entries.some((entry, i) => entry.kind === 'other' || (external.includes(metadata[i]!) && entry.kind !== 'missing')))
      throw new Error('unsupported_repository')
    const keys = fields(await text(['config', '--local', '--no-includes', '--name-only', '--null', '--list']))
    if (keys.some(key => /^(?:include\.|includeif\.|filter\.|hook\.|extensions\.worktreeconfig$|core\.worktree$)/i.test(key)))
      throw new Error('unsupported_repository')
    return true
  }

  async function blob(id: string): Promise<Content> {
    if (!id || /^0+$/.test(id))
      return { text: '' }
    if (!validId(id))
      throw new Error('invalid_object')
    const result = await run(['cat-file', 'blob', id])
    if (result.truncated)
      return 'large'
    return result.binary ? 'binary' : { text: result.stdout }
  }

  async function commitConfig() {
    const result = await workspace.run('git', [
      ...base, 'config', '--includes', '-z', '--get-regexp',
      '^((user|author|committer)\\.(name|email)|commit\\.gpgsign|core\\.(hookspath|repositoryformatversion)|hook\\..*)$',
    ], { env: environment })
    if (result.code === -1)
      throw new Error('git_missing')
    if (result.code !== 0 || result.binary || result.truncated || result.stderr)
      return null
    return result.stdout
  }

  return { root, path, available, run, text, stat, blob, commitConfig, readText: (relative: string) => workspace.readText(path(relative)) }
}

export type GitCommand = ReturnType<typeof createGitCommand>
