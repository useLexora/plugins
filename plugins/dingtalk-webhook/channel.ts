import type { MessageChannelModule, MessageChannelPlan } from './lexora'

type Input = Parameters<MessageChannelModule['formatMessage']>[0]

export function formatMessage({ protocol, text }: Input): MessageChannelPlan {
  if (protocol !== 'dingtalk-webhook')
    throw new TypeError('EXTENSION_MESSAGE_CHANNEL_UNAVAILABLE')
  if (typeof text !== 'string' || text.length > 4096 || !text.trim())
    throw new Error('EXTENSION_MESSAGE_CHANNEL_INVALID_TEXT')

  // DingTalk uses text.content, not content.text. Never add an at-list or a keyword.
  return { protocol, body: { msgtype: 'text', text: { content: text } } }
}
