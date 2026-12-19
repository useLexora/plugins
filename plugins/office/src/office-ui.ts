import type { OfficeLanguage, OfficeLocale } from './office-locale'

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}
export function sizeLabel(size: number) {
  return size < 1024 ? `${size} B` : size < 1024 ** 2 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 ** 2).toFixed(1)} MB`
}
export function dateLabel(time: number, language: OfficeLanguage) {
  return new Intl.DateTimeFormat(language, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(time)
}

type Choice<T> = { value: T; className?: string; label: () => string }
function choose<T extends string>(root: HTMLElement, locale: OfficeLocale, title: () => string, description: () => string, choices: Choice<T>[], signal?: AbortSignal): Promise<T | 'cancel'> {
  return new Promise(resolve => {
    if (signal?.aborted) { resolve('cancel'); return }
    const panel = element('dialog', 'office-dialog')
    const heading = element('h2')
    heading.id = `office-dialog-${crypto.randomUUID()}`
    panel.setAttribute('aria-labelledby', heading.id)
    const body = element('p')
    const actions = element('div', 'office-dialog-actions')
    const finish = (value: T | 'cancel') => {
      stop(); signal?.removeEventListener('abort', cancel); panel.close(); panel.remove(); resolve(value)
    }
    const cancel = () => finish('cancel')
    const buttons = choices.map(choice => {
      const button = element('button', choice.className)
      button.type = 'button'
      button.addEventListener('click', () => finish(choice.value))
      return button
    })
    const update = () => {
      heading.textContent = title(); body.textContent = description()
      choices.forEach((choice, index) => { buttons[index].textContent = choice.label() })
    }
    const stop = locale.subscribe(update)
    update()
    actions.append(...buttons); panel.append(heading, body, actions)
    panel.addEventListener('cancel', event => { event.preventDefault(); cancel() })
    signal?.addEventListener('abort', cancel, { once: true })
    root.append(panel); panel.showModal()
  })
}

export function confirmEditCopy(root: HTMLElement, locale: OfficeLocale, signal: AbortSignal) {
  const { t } = locale
  return choose(root, locale, () => t('原文件不可编辑', 'The original cannot be edited'),
    () => t('文件只读或已在其他页面打开。可以创建独立草稿，保存时选择新位置。', 'This file is read-only or open in another tab. Edit a separate draft and choose a new location when saving.'), [
      { value: 'cancel', label: () => t('取消', 'Cancel') },
      { value: 'copy', label: () => t('编辑副本', 'Edit a copy'), className: 'primary' },
    ], signal)
}

export function confirmLeaving(root: HTMLElement, locale: OfficeLocale, error: string, signal?: AbortSignal) {
  const { t } = locale
  return choose(root, locale, () => t('修改尚未保存', 'Unsaved changes'),
    () => `${locale.message(error)} ${t('已保存的版本会保留。你可以继续编辑、导出当前内容，或放弃本次修改。', 'Your saved versions will be kept. Continue editing, export the current contents, or discard your changes.')}`, [
      { value: 'cancel', label: () => t('继续编辑', 'Keep editing') },
      { value: 'discard', label: () => t('放弃修改', 'Discard changes'), className: 'danger-text' },
      { value: 'export', label: () => t('导出后离开', 'Export and leave'), className: 'primary' },
    ], signal)
}

export function confirmLocalClose(root: HTMLElement, locale: OfficeLocale, name: string, signal?: AbortSignal) {
  const { t } = locale
  return choose(root, locale, () => t(`保存对 ${name} 的修改？`, `Save changes to ${name}?`),
    () => t('当前修改尚未保存到文件。', 'Your changes have not been saved to this file.'), [
      { value: 'cancel', label: () => t('取消', 'Cancel') },
      { value: 'discard', label: () => t('不保存', 'Don’t save') },
      { value: 'save', label: () => t('保存', 'Save'), className: 'primary' },
    ], signal)
}
