import type { MessageChannelModule, MessageChannelPlan } from './lexora'

type Input = Parameters<MessageChannelModule['formatMessage']>[0]

export function formatMessage({ protocol, text }: Input): MessageChannelPlan {
  if (protocol !== 'feishu-webhook')
    throw new TypeError('EXTENSION_MESSAGE_CHANNEL_UNAVAILABLE')
  if (typeof text !== 'string' || text.length > 4096 || !text.trim())
    throw new Error('EXTENSION_MESSAGE_CHANNEL_INVALID_TEXT')

  const body = { msg_type: 'text', content: { text } } as const
  // JSON escaping affects the byte count. The host rechecks after adding any signature.
  if (new TextEncoder().encode(JSON.stringify(body)).byteLength > 20_000)
    throw new RangeError('EXTENSION_MESSAGE_CHANNEL_INVALID_TEXT')

  return { protocol, body }
}
