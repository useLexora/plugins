# 飞书群机器人 · Webhook / Feishu Group Bot · Webhook

## 使用

独立适配，未署名，非官方。需要支持本分支新增 `messageChannels` 的 Lexora 桌面版（API 5，`>=0.28.0 <1.0.0`）；仅版本号匹配并不够。

1. 在「连接 → 消息渠道 → 添加渠道」中安装或启用此包，选择「飞书 Feishu」。
2. 填写连接名称和飞书群自定义机器人的原始 Webhook（`open.feishu.cn`）；若启用签名校验，另填签名密钥。保存后，在投递规则中选择对应群。
3. 仅发送 `msg_type: text`，不生成卡片。群机器人若要求关键词，请让原消息包含它。JSON 请求体上限为 20,000 字节；插件检查转义后的正文结构，宿主会在加签后检查完整请求体。

仅格式化本次授权的纯文本。含标题和换行在内，最多 4,096 个 UTF-16 码元；拒绝空白或超长消息，不截断、不拆分。凭据和接收目标仅在 Lexora 中设置，不写入插件。测试会真实发送，平台接受不代表已读。

## Usage

Independent, unsigned, unofficial adapter. Requires a Lexora desktop build with this branch’s new `messageChannels` capability (API 5, `>=0.28.0 <1.0.0`). The version alone is not sufficient.

1. In **Connections → Message channels → Add channel**, install or enable this package and select **飞书 Feishu**.
2. Name the connection and enter the original Feishu custom bot webhook on `open.feishu.cn`. If signature verification is enabled, enter its signing secret separately. Save and select the associated group in the delivery rule.
3. Only `msg_type: text` is supported, not cards. Include any required bot keyword in the original message. The JSON body limit is 20,000 bytes: the plugin checks the escaped payload and the host rechecks the full signed body.

Only the authorized plain text is formatted. The 4,096 UTF-16 code unit limit includes the title and line breaks. Blank or oversized messages are rejected, never truncated or split. Configure credentials and recipients in Lexora only, not in the plugin. A test sends a real message; acceptance does not imply a read receipt.
