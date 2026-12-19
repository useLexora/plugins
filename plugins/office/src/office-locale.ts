import type { ViewContext } from './lexora'
import { englishMessage } from './office-messages'

export type OfficeLanguage = 'zh-CN' | 'en-US'
export type OfficeLocale = ReturnType<typeof createOfficeLocale>
export type OfficeText = string | ((locale: OfficeLocale) => string)

export function officeLanguage(language?: string): OfficeLanguage {
  return language === 'en-US' ? 'en-US' : 'zh-CN'
}

export function createOfficeLocale(context?: ViewContext) {
  let language = officeLanguage(context?.environment?.language)
  const listeners = new Set<() => void>()
  const subscription = context?.onEnvironmentChange?.(environment => {
    const next = officeLanguage(environment.language)
    if (language === next) return
    language = next
    for (const listener of listeners) listener()
  })
  context?.signal.addEventListener('abort', () => { subscription?.dispose(); listeners.clear() }, { once: true })
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  const t = (zh: string, en: string) => language === 'en-US' ? en : zh
  const message = (text: string) => language === 'en-US' ? englishMessage(text) : text
  const editorLanguage = () => language === 'en-US' ? 'en' as const : 'zh' as const
  const onLanguageChanged = (handler: (lang: 'zh' | 'en') => void) => {
    const update = () => handler(editorLanguage())
    update()
    return subscribe(update)
  }
  return { getLanguage: () => language, editorLanguage, subscribe, onLanguageChanged, t, message }
}

export const defaultLocale = createOfficeLocale()

export function officeText(locale: OfficeLocale, text: OfficeText) {
  return typeof text === 'string' ? locale.message(text) : text(locale)
}
