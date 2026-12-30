# 微信 ClawBot · 私聊 / WeChat ClawBot · Direct Messages

## 使用

独立适配，未署名，非官方。需要支持本分支新增 `messageChannels` 的 Lexora 桌面版（API 5，`>=0.28.0 <1.0.0`）；仅版本号匹配并不够。

1. 在「连接 → 消息渠道 → 添加渠道」中安装或启用此包，选择「微信 WeChat ClawBot」。
2. 命名连接，获取二维码并用微信扫码确认。若提示数字验证，按提示完成。再用扫码账号私聊机器人，单独发送界面显示的配对码。配对成功后，在投递规则中选择此私聊。
3. 仅支持一条 iLink 文本项（`type: 1`），不支持群聊、附件或接收指令。只在配对时轮询；会话失效后需重新绑定并重新选择目标。发送频率受微信限制。

仅格式化本次授权的纯文本。含标题和换行在内，最多 4,096 个 UTF-16 码元；拒绝空白或超长消息，不截断、不拆分。凭据和接收目标仅在 Lexora 中设置，不写入插件。测试会真实发送，平台接受不代表已读。

## Usage

Independent, unsigned, unofficial adapter. Requires a Lexora desktop build with this branch’s new `messageChannels` capability (API 5, `>=0.28.0 <1.0.0`). The version alone is not sufficient.

1. In **Connections → Message channels → Add channel**, install or enable this package and select **微信 WeChat ClawBot**.
2. Name the connection, request a QR code and confirm the scan in WeChat. Complete numeric verification if prompted. From that account, privately send the displayed pairing code alone to the bot. After pairing, select this chat in the delivery rule.
3. One iLink text item (`type: 1`) only. No groups, attachments or inbound commands. Polling stops after pairing. Reconnect and reselect the recipient if the session expires. WeChat rate limits apply.

Only the authorized plain text is formatted. The 4,096 UTF-16 code unit limit includes the title and line breaks. Blank or oversized messages are rejected, never truncated or split. Configure credentials and recipients in Lexora only, not in the plugin. A test sends a real message; acceptance does not imply a read receipt.
