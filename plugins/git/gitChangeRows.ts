import type { Changes } from './gitTypes'

type FileChange = Changes['changes'][number]
type ChangeGroup = 'index' | 'working'
interface Folder<T> {
  folders: Map<string, Folder<T>>
  files: T[]
}
interface Entry {
  key: string
  name: string
  path: string
  depth: number
}
interface ChangeRow extends Entry {
  group: ChangeGroup
  kind: 'group' | 'folder' | 'file'
  count?: number
  status?: string
  deleted?: boolean
}

export function selectionPaths(changes: readonly FileChange[], group: ChangeGroup, folderPath: string) {
  return changes
    .filter(file => file[group] && file[group] !== 'U' && (!folderPath || file.path.startsWith(folderPath + '/')))
    .map(file => file.path)
}

export function discardPaths(changes: readonly FileChange[], folderPath: string) {
  return changes
    .filter(file => (file.working === 'M' || file.working === 'D') && (!folderPath || file.path.startsWith(folderPath + '/')))
    .map(file => file.path)
}

export function fileRows<T extends { path: string }>(files: readonly T[], group: string, tree: boolean, folded: ReadonlySet<string>) {
  const rows: (Entry & ({ kind: 'folder' } | { kind: 'file', file: T }))[] = []
  const root: Folder<T> = { folders: new Map(), files: [] }
  for (const file of files) {
    let current = root
    if (tree) {
      for (const name of file.path.split('/').slice(0, -1)) {
        let next = current.folders.get(name)
        if (!next) {
          next = { folders: new Map(), files: [] }
          current.folders.set(name, next)
        }
        current = next
      }
    }
    current.files.push(file)
  }
  function append(current: Folder<T>, prefix: string, depth: number) {
    for (const [first, child] of current.folders) {
      let node = child
      let name = first
      while (!node.files.length && node.folders.size === 1) {
        const [part, nested] = node.folders.entries().next().value!
        name += `/${part}`
        node = nested
      }
      const path = prefix + name
      const key = `${group}:d:${path}`
      rows.push({ key, kind: 'folder', name, path, depth })
      if (!folded.has(key))
        append(node, `${path}/`, depth + 1)
    }
    for (const file of current.files) {
      const { path } = file
      rows.push({ key: `${group}:f:${path}`, kind: 'file', name: path.split('/').at(-1)!, path, depth, file })
    }
  }
  append(root, '', 0)
  return rows
}

export function gitChangeRows(changes: readonly FileChange[], tree: boolean, folded: ReadonlySet<string>) {
  const rows: ChangeRow[] = []
  for (const group of ['index', 'working'] as const) {
    const files = changes.filter(file => file[group])
    if (!files.length)
      continue
    rows.push({ key: group, group, kind: 'group', name: '', path: '', depth: 0, count: files.length })
    if (folded.has(group))
      continue
    for (const item of fileRows(files, group, tree, folded)) {
      if (item.kind === 'folder')
        rows.push({ ...item, group })
      else
        rows.push({ ...item, group, status: item.file[group], deleted: (item.file.working || item.file.index) === 'D' })
    }
  }
  return rows
}
