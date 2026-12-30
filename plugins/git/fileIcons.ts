import type { FileIconResource, ViewContext } from './lexora'
import { element, icon } from './panel.ts'

interface PendingIcon {
  resource: FileIconResource
  image: HTMLImageElement
  key: string
}

export function createFileIcons(context: ViewContext) {
  const pending: PendingIcon[] = []
  const cache = new Map<string, string>()
  function render(path: string, expanded?: boolean) {
    const kind = expanded === undefined ? 'file' : 'directory'
    const fallback = () => icon(kind === 'file' ? 'file' : 'folder')
    if (!context.resolveFileIcons)
      return fallback()
    const key = `${expanded ?? 'file'}:${path}`
    const image = element('img', 'resource-icon')
    image.alt = ''
    image.draggable = false
    image.onerror = () => image.replaceWith(fallback())
    const url = cache.get(key)
    if (url)
      image.src = url
    else
      pending.push({ key, image, resource: { path, kind, expanded } })
    return image
  }
  async function resolve(batch: PendingIcon[]) {
    const urls = await context.resolveFileIcons(batch.map(item => item.resource)).catch(() => [])
    if (context.signal.aborted)
      return
    batch.forEach(({ key, image, resource }, i) => {
      if (!image.isConnected)
        return
      const url = urls[i]
      if (url) {
        cache.set(key, url)
        image.src = url
      }
      else {
        image.replaceWith(icon(resource.kind === 'file' ? 'file' : 'folder'))
      }
    })
  }
  function flush() {
    while (pending.length)
      void resolve(pending.splice(0, 128))
  }
  return { render, flush, reset: () => cache.clear() }
}
