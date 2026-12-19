import type { Json, ViewContext } from './lexora'

interface Settings { enabled: boolean, intervalMinutes: number, nextRunAt: number | null }
const command = 'lexora.water-reminder'
const messages = {
  'zh-CN': {
    page: '喝水提醒', title: '喝水提醒小助手', description: '给忙碌的自己，留一点喝水的时间。',
    enable: '开启提醒', enableHint: '到时间后发送一条系统通知',
    interval: '提醒间隔', intervalHint: '每次保存后重新计时', minutes: '分钟',
    next: '下一次提醒', paused: '已暂停', save: '保存设置', test: '发送测试通知',
    note: '关闭此页面后仍会提醒；退出 Lexora 后暂停，重新打开后继续。错过的提醒不会补发。',
    saved: '已保存，将按新的间隔提醒。', stopped: '已暂停提醒。', sent: '测试通知已发送。',
    blocked: '系统通知未开启，请在 Lexora 和系统设置中检查通知权限。',
    invalid: '请输入 1 到 1440 之间的整数。', failed: '操作未完成，请重试。',
  },
  'en-US': {
    page: 'Water Reminder', title: 'Water Reminder', description: 'Make time for a sip of water on busy days.',
    enable: 'Enable reminders', enableHint: 'Get a desktop notification when it’s time to drink water.',
    interval: 'Reminder interval', intervalHint: 'Saving restarts the timer.', minutes: 'minutes',
    next: 'Next reminder', paused: 'Paused', save: 'Save settings', test: 'Send test notification',
    note: 'Reminders continue after you close this page. They pause when you quit Lexora and resume when you reopen it. Missed reminders are skipped.',
    saved: 'Saved. Reminders will follow the new interval.', stopped: 'Reminders paused.', sent: 'Test notification sent.',
    blocked: 'Notifications are off. Check notification permissions in Lexora and your system settings.',
    invalid: 'Enter a whole number from 1 to 1440.', failed: 'Could not complete the action. Please try again.',
  },
}
type Feedback = 'saved' | 'stopped' | 'sent' | 'blocked' | 'failed'

function settings(value: Json): Settings {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.enabled !== 'boolean' || typeof value.intervalMinutes !== 'number' || (value.nextRunAt !== null && typeof value.nextRunAt !== 'number'))
    throw new Error('EXTENSION_SETTINGS_INVALID')
  return { enabled: value.enabled, intervalMinutes: value.intervalMinutes, nextRunAt: value.nextRunAt }
}

export async function render(api: ViewContext, container: HTMLElement) {
  let current = settings(await api.commands.execute(`${command}.get`))
  if (api.signal.aborted)
    return
  const stylesheet = document.createElement('link')
  stylesheet.rel = 'stylesheet'
  stylesheet.href = new URL('./style.css', import.meta.url).href
  document.head.append(stylesheet)
  container.innerHTML = `<article class="reminder">
    <img class="reminder__mark" src="${new URL('./icon.svg', import.meta.url).href}" alt="" aria-hidden="true">
    <h1 data-text="title"></h1>
    <p class="description" data-text="description"></p>
    <form>
      <label class="row"><span><strong id="enable" data-text="enable"></strong><small id="enable-hint" data-text="enableHint"></small></span><input name="enabled" type="checkbox" role="switch" aria-labelledby="enable" aria-describedby="enable-hint"></label>
      <label class="row"><span><strong id="interval" data-text="interval"></strong><small id="interval-hint" data-text="intervalHint"></small></span><span class="interval"><input name="interval" type="number" min="1" max="1440" step="1" required aria-labelledby="interval" aria-describedby="minutes interval-hint"><span id="minutes" data-text="minutes"></span></span></label>
      <div class="next"><span data-text="next"></span><time>—</time></div>
      <div class="actions"><button type="submit" class="primary" data-text="save"></button><button type="button" data-test-notification data-text="test"></button></div>
    </form>
    <p class="feedback" role="status" aria-live="polite"></p>
    <p class="note" data-text="note"></p>
  </article>`
  const form = container.querySelector('form')!
  const enabled = container.querySelector<HTMLInputElement>('[name="enabled"]')!
  const interval = container.querySelector<HTMLInputElement>('[name="interval"]')!
  const next = container.querySelector('time')!
  const feedback = container.querySelector<HTMLParagraphElement>('.feedback')!
  const buttons = [...container.querySelectorAll<HTMLButtonElement>('button')]
  let language: keyof typeof messages
  let status: Feedback | null = null
  let busy = false
  function updateNext() {
    next.textContent = current.enabled && current.nextRunAt ? new Date(current.nextRunAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' }) : messages[language].paused
    next.dateTime = current.nextRunAt ? new Date(current.nextRunAt).toISOString() : ''
  }
  function showFeedback(value: Feedback | null) {
    status = value
    feedback.textContent = value ? messages[language][value] : ''
    feedback.classList.toggle('is-error', value === 'failed')
  }
  function validateInterval() {
    interval.setCustomValidity('')
    if (!interval.validity.valid)
      interval.setCustomValidity(messages[language].invalid)
  }
  function applyLanguage(environment: ViewContext['environment']) {
    const locale = environment.language === 'en-US' ? 'en-US' : 'zh-CN'
    if (language === locale)
      return
    language = locale
    container.lang = language
    const text = messages[language]
    for (const node of container.querySelectorAll<HTMLElement>('[data-text]'))
      node.textContent = text[node.dataset.text as keyof typeof text]
    showFeedback(status)
    validateInterval()
    updateNext()
    void api.setDocumentInfo?.({ title: text.page, dirty: false }).catch(() => {})
    void api.commands.execute(`${command}.language`, language).catch(() => showFeedback('failed'))
  }
  function restoreForm() {
    enabled.checked = current.enabled
    interval.value = String(current.intervalMinutes)
    validateInterval()
    updateNext()
  }
  async function run(action: () => Promise<Feedback>) {
    if (busy)
      return
    busy = true
    showFeedback(null)
    for (const button of buttons) button.disabled = true
    try { showFeedback(await action()) }
    catch { showFeedback('failed') }
    finally {
      busy = false
      for (const button of buttons) button.disabled = false
    }
  }
  interval.addEventListener('input', validateInterval, { signal: api.signal })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!form.reportValidity())
      return
    void run(async () => {
      current = settings(await api.commands.execute(`${command}.save`, { enabled: enabled.checked, intervalMinutes: interval.valueAsNumber }))
      restoreForm()
      return current.enabled ? 'saved' : 'stopped'
    })
  }, { signal: api.signal })
  buttons[1]!.addEventListener('click', () => void run(async () => {
    const shown = await api.commands.execute(`${command}.notify`, language)
    return shown ? 'sent' : 'blocked'
  }), { signal: api.signal })
  let timer: ReturnType<typeof setInterval> | undefined
  function refresh() {
    if (busy || !api.visible || api.signal.aborted)
      return
    void api.commands.execute(`${command}.get`).then((value) => {
      if (busy || !api.visible || api.signal.aborted)
        return
      current = settings(value)
      updateNext()
    }).catch(() => {})
  }
  function setVisible(visible: boolean) {
    clearInterval(timer)
    if (!visible || api.signal.aborted)
      return
    refresh()
    timer = setInterval(refresh, 15000)
  }
  const visibility = api.onVisibilityChange(setVisible)
  const environment = api.onEnvironmentChange(applyLanguage)
  api.signal.addEventListener('abort', () => {
    stylesheet.remove()
    clearInterval(timer)
    visibility.dispose()
    environment.dispose()
  }, { once: true })
  applyLanguage(api.environment)
  restoreForm()
  setVisible(api.visible)
}
