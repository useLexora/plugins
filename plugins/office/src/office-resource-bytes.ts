import type { ViewContext } from './lexora'
import { officeLanguage } from './office-locale'
export async function readOfficeResource(context: ViewContext, resource: { id: string }, maxBytes: number): Promise<Uint8Array> {
  let offset = 0
  const chunks: Uint8Array[] = []
  for (;;) {
    context.signal.throwIfAborted()
    const result = await context.resources.readBytes(resource, { offset, length: Math.min(64 * 1024, maxBytes - offset + 1) })
    if (result.size > maxBytes || offset + result.data.length > maxBytes) {
      const limit = Math.floor(maxBytes / 1024 / 1024)
      throw new Error(officeLanguage(context.environment?.language) === 'en-US' ? `The file exceeds the ${limit} MiB limit.` : `文件超过 ${limit} MiB 限制。`)
    }
    const data = new Uint8Array(result.data)
    chunks.push(data); offset += data.length
    if (result.eof) break
    if (!data.length) throw new Error(officeLanguage(context.environment?.language) === 'en-US' ? 'The file read ended early. Select the file again.' : '文件读取提前结束，请重新选择。')
  }
  const bytes = new Uint8Array(offset)
  offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}
