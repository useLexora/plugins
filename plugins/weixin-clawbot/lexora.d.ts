/** API 5 dedicated service entry. Export formatMessage, not activate. */
export type MessageChannelProtocol = 'feishu-webhook' | 'dingtalk-webhook' | 'telegram-bot' | 'weixin-ilink'
export interface MessageChannelContribution {
  id: string
  name: string
  protocol: MessageChannelProtocol
}
export type MessageChannelPlan
  = | { protocol: 'feishu-webhook', body: { msg_type: 'text', content: { text: string } } }
    | { protocol: 'dingtalk-webhook', body: { msgtype: 'text', text: { content: string } } }
    | { protocol: 'telegram-bot', body: { text: string } }
    | { protocol: 'weixin-ilink', body: { item_list: [{ type: 1, text_item: { text: string } }] } }
export interface MessageChannelModule {
  /** Return the exact authorized text in the declared protocol's body; no credentials, addressing or additional fields. */
  formatMessage: (input: Readonly<{ protocol: MessageChannelProtocol, text: string }>) => MessageChannelPlan | Promise<MessageChannelPlan>
}
