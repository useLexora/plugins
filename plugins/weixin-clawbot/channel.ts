import type { MessageChannelModule, MessageChannelPlan } from './lexora'

type Input = Parameters<MessageChannelModule['formatMessage']>[0]

export function formatMessage({ protocol, text }: Input): MessageChannelPlan {
  if (protocol !== 'weixin-ilink')
    throw new TypeError('EXTENSION_MESSAGE_CHANNEL_UNAVAILABLE')
  if (typeof text !== 'string' || text.length > 4096 || !text.trim())
    throw new Error('EXTENSION_MESSAGE_CHANNEL_INVALID_TEXT')

  // iLink type 1 is a single text item. Lexora supplies the paired chat context.
  return { protocol, body: { item_list: [{ type: 1, text_item: { text } }] } }
}
