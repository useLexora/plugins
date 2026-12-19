function formatError(message, t) {
  const match = /^Qwen3\.5 GGUF 结构不匹配：(.+)；请选择完整的 dense qwen35 GGUF，或升级插件后重试$/.exec(message)
  if (!match) return t(message)
  const detail = t(match[1])
    .replace(/ 缺失或不合法$/, ' is missing or invalid')
    .replace(/ 缺失或维度错误$/, ' is missing or has incorrect dimensions')
  return `Qwen3.5 GGUF structure mismatch: ${detail}. Choose a complete dense qwen35 GGUF or update the plugin and try again.`
}

function fileWarning(message, t) {
  const separator = message.indexOf('：')
  if (separator < 0) return t(message)
  const reason = message.slice(separator + 1)
  const translated = formatError(reason, t)
  return reason === translated ? message : `${message.slice(0, separator)}: ${translated}`
}

function warning(message, t) {
  const platform = /^此模型的原生引擎尚无 (macOS ARM64|Windows x64) 适配；文件和配置已保留。$/.exec(message)
  if (platform) return `The native engine for this model is not available on ${platform[1]} yet. Files and settings were kept.`
  return t(message)
}

export function translateFeedback(message, t) {
  const direct = t(message)
  if (direct !== message || typeof message !== 'string') return direct
  const parts = message.split(/(?<=。) | (?=资源已准备，当前运行绑定未切换)/)
  if (parts.length > 1) return parts.map(part => warning(part, t)).join(' ')
  const match = pattern => pattern.exec(message)?.[1]
  const labels = value => value.split('、').map(label => t(label)).join(', ')
  const builds = match(/^发现 (\d+) 个引擎构建；安装后可手动切换，当前运行不受影响$/)
  if (builds) return `Found ${builds} engine ${builds === '1' ? 'build' : 'builds'}. Install and switch manually. Running models are unaffected.`
  const version = /^此模型需要 llama\.cpp (.+) 或更新版本，当前为 (.+)。请更新引擎后再启用，模型文件无需重新下载。$/.exec(message)
  if (version) return `This model requires llama.cpp ${version[1]} or later. You have ${version[2]}. Update the engine before enabling the model. You don’t need to download the files again.`
  const context = match(/^所选上下文超过模型声明的原生长度 (\d+)；长上下文质量与兼容性需验证，不限制用户选择。$/)
  if (context) return `The context exceeds the model’s native length of ${Number(context).toLocaleString('en-US')}. Check quality and compatibility with longer contexts. You can still use this value.`
  const backend = match(/^已报告 GPU，建议尝试 (Metal|Vulkan)。$/)
  if (backend) return `A GPU was reported. Try ${backend}.`
  const task = match(/^当前未接入 (.+) 用途；若标签不准确，可手动选择加载方式尝试。$/)
  if (task) return `The ${task} task is not supported yet. If the tag is inaccurate, try choosing a loading method manually.`
  const missing = match(/^需要补充(.+)；可选择其他加载方式，或下载完整文件后导入。$/)
  if (missing) return `Missing: ${labels(missing)}. Choose another loading method or download and import the complete set of files.`
  const catalog = match(/^无法读取模型目录（(\d+)）$/)
  if (catalog) return `Couldn’t read the model catalog (${catalog}).`
  const update = match(/^无法检查引擎更新（(\d+|无响应)）$/)
  if (update) return `Couldn’t check for engine updates (${t(update)}).`
  const invalid = match(/^引擎更新目录无效：(.+)$/)
  if (invalid) return `Invalid engine update catalog: ${t(invalid).replace(/^不可变资源身份冲突（(.+)）$/, 'Immutable resource ID conflict ($1)')}`
  const server = match(/^请选择一个 (.+) 入口及其同目录动态库$/)
  if (server) return `Choose one ${server} executable and its shared libraries from the same folder.`
  const checksum = match(/^请填写 (.+) 的完整 SHA-256（64 位十六进制字符）$/)
  if (checksum) return `Enter the full SHA-256 for ${checksum} (64 hexadecimal characters).`
  const failure = match(/^未识别到可用的本地模型。(.+)$/s)
  if (failure) return `No usable local model found. ${failure.split(/；(?=[^；：]+：)/).map(item => fileWarning(item, t)).join('; ')}`
  const file = match(/^文件大小不合法：(.+)$/)
  if (file) return `Invalid file size: ${file}`
  const required = match(/^模型缺少必要文件：(.+)$/)
  if (required) return `Required model files missing: ${labels(required)}`
  const data = match(/^Kokoro 配套数据不完整：(.+)$/)
  if (data) return `Missing Kokoro companion data: ${labels(data)}`
  const handle = match(/^(.+)不是此快照内的合法文件句柄$/)
  if (handle) return `Invalid file handle for ${t(handle)} in this selection.`
  const role = match(/^请选择(.+)$/)
  if (role && t(role) !== role) return `Choose ${t(role)}.`
  const field = match(/^参数不合法：(.+)$/)
  if (field) return `Invalid setting: ${t(field)}`
  const error = match(/^保存失败，草稿已保留：(.+)$/s)
  if (error) return `Couldn’t save. Your draft was kept: ${t(error)}`
  const binding = match(/^(.+)；运行绑定恢复失败，当前绑定状态未确认，请停止模型后重试$/)
  if (binding) return `${t(binding)} Couldn’t restore the runtime binding. Its status is unknown. Stop the model and try again.`
  return message.includes('：') ? fileWarning(message, t) : warning(message, t)
}
