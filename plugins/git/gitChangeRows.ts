import type { ExtensionDataSnapshot } from './lexora'

type FileChange = NonNullable<ExtensionDataSnapshot<'repository.changes'>['value']>['changes'][number]
type ChangeGroup = 'index' | 'working'
interface Folder {
  folders: Map<string, Folder>
  files: FileChange[]
}
interface ChangeRow {
  key: string
  group: ChangeGroup
  kind: 'group' | 'folder' | 'file'
  name: string
  path: string
  depth: number
  count?: number
  status?: string
  deleted?: boolean
}

function folder(): Folder {
  return { folders: new Map(), files: [] }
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
    const root = folder()
    for (const file of files) {
      let current = root
      if (tree) {
        for (const name of file.path.split('/').slice(0, -1)) {
          let next = current.folders.get(name)
          if (!next) {
            next = folder()
            current.folders.set(name, next)
          }
          current = next
        }
      }
      current.files.push(file)
    }
    function append(current: Folder, prefix: string, depth: number) {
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
        rows.push({ key, group, kind: 'folder', name, path, depth })
        if (!folded.has(key))
          append(node, `${path}/`, depth + 1)
      }
      for (const file of current.files) {
        const { path } = file
        rows.push({ key: `${group}:f:${path}`, group, kind: 'file', name: path.split('/').at(-1)!, path, depth, status: file[group], deleted: (file.working || file.index) === 'D' })
      }
    }
    append(root, '', 0)
  }
  return rows
}
