# Telegram 机器人 · 文本消息 / Telegram Bot · Text Messages

## 使用

独立适配，未署名，非官方。需要支持本分支新增 `messageChannels` 的 Lexora 桌面版（API 5，`>=0.28.0 <1.0.0`）；仅版本号匹配并不够。

1. 在「连接 → 消息渠道 → 添加渠道」中安装或启用此包，选择「Telegram Bot」。
2. 命名连接，填入 BotFather 提供的机器人令牌并保存。点「添加目标」，填写名称和数字聊天 ID，每个目标单独保存。群组 ID 保留负号；不接受用户名、零或前导零。
3. 私聊请先向机器人发起会话；群聊请确认机器人有发言权限。在投递规则中选择相应目标。仅向 `sendMessage` 提供 `text`，不设置 `parse_mode`，不解析 Markdown 或 HTML。

仅格式化本次授权的纯文本。含标题和换行在内，最多 4,096 个 UTF-16 码元；拒绝空白或超长消息，不截断、不拆分。凭据和接收目标仅在 Lexora 中设置，不写入插件。测试会真实发送，平台接受不代表已读。

## Usage

Independent, unsigned, unofficial adapter. Requires a Lexora desktop build with this branch’s new `messageChannels` capability (API 5, `>=0.28.0 <1.0.0`). The version alone is not sufficient.

1. In **Connections → Message channels → Add channel**, install or enable this package and select **Telegram Bot**.
2. Name the connection, enter the bot token from BotFather and save. Add each recipient separately with a name and numeric chat ID. Keep the minus sign on group IDs. Usernames, zero and leading zeros are not accepted.
3. For direct messages, start a chat with the bot first. For groups, verify that the bot can post. Select the recipient in the delivery rule. The adapter provides only `text` to `sendMessage`, with no `parse_mode`, Markdown or HTML formatting.

Only the authorized plain text is formatted. The 4,096 UTF-16 code unit limit includes the title and line breaks. Blank or oversized messages are rejected, never truncated or split. Configure credentials and recipients in Lexora only, not in the plugin. A test sends a real message; acceptance does not imply a read receipt.
