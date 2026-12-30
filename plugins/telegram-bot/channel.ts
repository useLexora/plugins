import type { MessageChannelModule, MessageChannelPlan } from './lexora'

type Input = Parameters<MessageChannelModule['formatMessage']>[0]

export function formatMessage({ protocol, text }: Input): MessageChannelPlan {
  if (protocol !== 'telegram-bot')
    throw new TypeError('EXTENSION_MESSAGE_CHANNEL_UNAVAILABLE')
  if (typeof text !== 'string' || text.length > 4096 || !text.trim())
    throw new Error('EXTENSION_MESSAGE_CHANNEL_INVALID_TEXT')

  // No parse_mode: Markdown punctuation and HTML-like strings remain literal.
  // The host binds the approved chat_id at send time.
  return { protocol, body: { text } }
}
