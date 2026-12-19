import type { ExtensionContext } from './lexora'

const scheduleId = 'drink-water'

export function activate(context: ExtensionContext) {
  const { id } = context.extension
  context.subscriptions.add(context.commands.register(`${id}.get`, async () => {
    const schedule = await context.schedules.get(scheduleId)
    return schedule ? { enabled: schedule.enabled, intervalMinutes: schedule.intervalMinutes, nextRunAt: schedule.nextRunAt } : { enabled: false, intervalMinutes: 60, nextRunAt: null }
  }))
  context.subscriptions.add(context.commands.register(`${id}.save`, async ({ arguments: input }) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.enabled !== 'boolean' || typeof input.intervalMinutes !== 'number' || !Number.isInteger(input.intervalMinutes) || input.intervalMinutes < 1 || input.intervalMinutes > 1440)
      throw new Error('EXTENSION_SETTINGS_INVALID')
    const schedule = await context.schedules.set({ id: scheduleId, command: `${id}.notify`, enabled: input.enabled, intervalMinutes: input.intervalMinutes })
    return { enabled: schedule.enabled, intervalMinutes: schedule.intervalMinutes, nextRunAt: schedule.nextRunAt }
  }))
  context.subscriptions.add(context.commands.register(`${id}.language`, async ({ language, arguments: input }) => {
    if (!language && (input === 'zh-CN' || input === 'en-US') && input !== await context.storage.get())
      await context.storage.set(input)
  }))
  context.subscriptions.add(context.commands.register(`${id}.notify`, async ({ language, arguments: input }) => {
    const locale = language ?? (typeof input === 'string' ? input : await context.storage.get())
    return context.notifications.show(locale === 'en-US'
      ? { title: 'Time for water', body: 'Take a short break, have some water and stretch.' }
      : { title: '该喝水啦', body: '放下手边的事情，喝杯水，稍微活动一下吧。' })
  }))
}
