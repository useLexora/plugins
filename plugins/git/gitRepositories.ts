import type { WorkspaceApi } from './lexora'
import { validPath } from './gitCommand.ts'

const ignored = new Set(['.git', 'node_modules', 'vendor', 'target', 'dist', 'build', '.cache', '.venv'])

export async function discoverRepositories(workspace: Pick<WorkspaceApi, 'listDirectories' | 'stat'>, deep: boolean, current: () => boolean) {
  const roots = new Set<string>()
  const queue = ['']
  let remaining = deep ? 64 : 8
  let limited = false
  let unsupported = false
  const [marker] = await workspace.stat(['.git'])
  if (marker?.kind === 'directory')
    roots.add('')
  else if (marker?.kind !== 'missing')
    unsupported = true

  // Only inspect metadata here. Git is invoked for the selected repository, not for every child.
  for (const parent of queue) {
    let cursor: string | undefined
    do {
      if (!current())
        return
      if (!remaining--)
        return { roots: [...roots], limited: true, unsupported }
      try {
        const page = await workspace.listDirectories(parent, cursor)
        const children = page.paths.filter(path => validPath(path) && !ignored.has(path.split('/').at(-1)!) && path.length <= 4091)
        if (children.length && current()) {
          const entries = await workspace.stat(children.map(path => `${path}/.git`))
          for (const [i, child] of children.entries()) {
            const kind = entries[i]?.kind
            if (kind === 'directory')
              roots.add(child)
            else if (kind !== 'missing')
              unsupported = true
            else if (deep && child.split('/').length < 3)
              queue.push(child)
          }
        }
        cursor = page.nextCursor ?? undefined
      }
      catch {
        limited = true
        break
      }
    } while (cursor)
  }
  return { roots: [...roots], limited, unsupported }
}
