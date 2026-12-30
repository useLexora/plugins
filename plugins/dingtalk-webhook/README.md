# 钉钉群机器人 · Webhook / DingTalk Group Bot · Webhook

## 使用

独立适配，未署名，非官方。需要支持本分支新增 `messageChannels` 的 Lexora 桌面版（API 5，`>=0.28.0 <1.0.0`）；仅版本号匹配并不够。

1. 在「连接 → 消息渠道 → 添加渠道」中安装或启用此包，选择「钉钉 DingTalk」。
2. 命名连接，填写钉钉群自定义机器人原始 Webhook（`oapi.dingtalk.com/robot/send`，保留内含的 `access_token`）。启用加签时另填签名密钥，不手工附加时间戳或签名。保存后在投递规则中选择对应群。
3. 只生成 `msgtype: text` 和 `text.content`，不附加 @ 列表、Markdown 或安全关键词。若机器人要求关键词，请让原消息包含它；如有限制来源 IP，请先核对运行 Lexora 的网络。

仅格式化本次授权的纯文本。含标题和换行在内，最多 4,096 个 UTF-16 码元；拒绝空白或超长消息，不截断、不拆分。凭据和接收目标仅在 Lexora 中设置，不写入插件。测试会真实发送，平台接受不代表已读。

## Usage

Independent, unsigned, unofficial adapter. Requires a Lexora desktop build with this branch’s new `messageChannels` capability (API 5, `>=0.28.0 <1.0.0`). The version alone is not sufficient.

1. In **Connections → Message channels → Add channel**, install or enable this package and select **钉钉 DingTalk**.
2. Name the connection and enter the original DingTalk group bot webhook on `oapi.dingtalk.com/robot/send`, retaining its `access_token`. If signing is enabled, enter the secret separately. Do not append a timestamp or signature. Save and select the group in the delivery rule.
3. Only `msgtype: text` and `text.content` are generated. The adapter adds no mention list, Markdown or security keywords. Include any required keyword in the source text and check the Lexora host’s network against any IP allowlist.

Only the authorized plain text is formatted. The 4,096 UTF-16 code unit limit includes the title and line breaks. Blank or oversized messages are rejected, never truncated or split. Configure credentials and recipients in Lexora only, not in the plugin. A test sends a real message; acceptance does not imply a read receipt.
