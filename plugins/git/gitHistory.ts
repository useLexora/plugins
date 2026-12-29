import type { GitCommand } from './gitCommand'
import type { Diff, History, RepositoryCommit } from './gitTypes'
import { fields, MAX_CHANGES, renderDiff, validId, validPath } from './gitCommand.ts'

const PAGE_SIZE = 200
const MAX_MESSAGE = 64 * 1024
const logOptions = ['--no-show-signature', '--no-notes', '--no-patch', '--no-color', '-z']

function prefix(text: string, length: number) {
  return text.length <= length ? text : Array.from(text.slice(0, length * 2)).slice(0, length).join('')
}

function parseEntry(data: string[], offset: number): History['commits'][number] {
  const id = data[offset]!
  const parents = data[offset + 1]!.split(' ').filter(Boolean).slice(0, 16)
  const time = Number(data[offset + 2])
  if (!validId(id) || !parents.every(validId) || !Number.isSafeInteger(time))
    throw new Error('invalid_output')
  return {
    id,
    parents,
    time,
    author: prefix(data[offset + 3]!, 100),
    summary: prefix(data[offset + 4]!, 300),
    labels: data[offset + 5]!.split(', ').filter(Boolean).slice(0, 4).map(label => prefix(label.replace(/^tag: /, ''), 100)),
  }
}

function parseFile(header: string, path: string) {
  const [oldMode, newMode, before, after, status] = header.split(' ')
  if (!oldMode?.startsWith(':') || !newMode || !before || !after || !status || !validId(before) || !validId(after))
    throw new Error('invalid_output')
  return { path, status, before, after, binary: oldMode === ':160000' || newMode === '160000' }
}

function count(value: string) {
  if (value === '-')
    return null
  const number = Number(value)
  if (!value || !Number.isSafeInteger(number) || number < 0)
    throw new Error('invalid_output')
  return number
}

function parseFiles(data: string[], result: RepositoryCommit) {
  let stats = 0
  while (data[stats]?.startsWith(':'))
    stats += 2
  if (data.length !== stats + stats / 2)
    throw new Error('invalid_output')
  for (let i = 0; i < stats; i += 2) {
    if (result.files.length === MAX_CHANGES) {
      result.limited = true
      break
    }
    const { path, status } = parseFile(data[i]!, data[i + 1]!)
    const line = data[stats + i / 2]!
    const first = line.indexOf('\t')
    const second = line.indexOf('\t', first + 1)
    if (first < 0 || second < 0 || line.slice(second + 1) !== path)
      throw new Error('invalid_output')
    if (!validPath(path)) {
      result.limited = true
      continue
    }
    result.files.push({
      path,
      status: status === 'A' || status === 'D' ? status : 'M',
      additions: count(line.slice(0, first)),
      deletions: count(line.slice(first + 1, second)),
    })
  }
}

export function createGitHistory(git: GitCommand) {
  async function history(cursor?: { offset: number, after: string }): Promise<History | null> {
    if (!await git.available())
      return null
    if (cursor && (!Number.isInteger(cursor.offset) || cursor.offset < 1 || cursor.offset > 0xFFFFFFFF || !validId(cursor.after)))
      return null
    const head = await git.readText('.git/HEAD')
    if (typeof head === 'string')
      throw new Error('invalid_output')
    const branch = head.text.trim().match(/^ref: refs\/heads\/(.+)$/)?.[1] ?? 'HEAD'
    const data = fields(await git.text([
      'log', '--branches', '--topo-order', `--max-count=${PAGE_SIZE + (cursor ? 2 : 1)}`, `--skip=${cursor ? cursor.offset - 1 : 0}`,
      ...logOptions, '--decorate=short', '--decorate-refs=refs/heads/*', '--decorate-refs=refs/tags/*',
      '--format=%H%x00%P%x00%ct%x00%an%x00%s%x00%D', ...(branch === 'HEAD' ? ['HEAD'] : []), '--',
    ]))
    if (data.length % 6)
      throw new Error('invalid_output')
    if (cursor && data[0] !== cursor.after)
      return null
    const commits: History['commits'] = []
    let offset = cursor ? 6 : 0
    for (; offset < data.length && commits.length < PAGE_SIZE; offset += 6)
      commits.push(parseEntry(data, offset))
    return { branch, commits, limited: offset < data.length }
  }

  async function read(id: string, path?: string) {
    if (!validId(id) || (path !== undefined && !validPath(path)))
      throw new Error('invalid_request')
    if (!await git.available())
      throw new Error('unsupported_repository')
    const refs = await git.text(['for-each-ref', '--count=1', '--format=%(objectname)', '--contains', id, 'refs/heads/'])
    if (!refs)
      await git.text(['merge-base', '--is-ancestor', id, 'HEAD'])
    const [commit, parents, body] = fields(await git.text(['log', '-1', ...logOptions, '--format=%H%x00%P%x00%B', id, '--']))
    if (commit !== id || parents === undefined || body === undefined)
      throw new Error('invalid_output')
    const parent = parents.split(' ', 1)[0]
    if (parent && !validId(parent))
      throw new Error('invalid_output')
    const tree = fields(await git.text([
      'diff-tree', '--root', '--no-commit-id', '--no-renames', '--raw', '--no-abbrev', '--no-color',
      '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '-r', '-z', ...(path ? [] : ['--numstat']),
      ...(parent ? [parent] : []), id, '--', ...(path ? [path] : []),
    ]))
    return { body, tree }
  }

  async function commit(id: string): Promise<RepositoryCommit> {
    const { body, tree } = await read(id)
    const full = body.replace(/\n+$/, '')
    const message = prefix(full, MAX_MESSAGE)
    const result: RepositoryCommit = { id, message, limited: full !== message, files: [] }
    parseFiles(tree, result)
    return result
  }

  async function commitDiff(id: string, path: string): Promise<Diff> {
    const { tree } = await read(id, path)
    if (tree.length !== 2 || tree[1] !== path)
      throw new Error('invalid_request')
    const file = parseFile(tree[0]!, path)
    if (file.binary)
      return 'binary'
    return renderDiff(await git.blob(file.before), await git.blob(file.after))
  }

  return { history, commit, commitDiff }
}
