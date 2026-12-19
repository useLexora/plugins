import { english } from './messages.js'
import { translateFeedback } from './feedback.js'

function createLocale(language) {
  const isEnglish = language === 'en-US'
  const numbers = new Intl.NumberFormat(language)
  const t = (message, args = undefined) => {
    const translation = isEnglish && Object.hasOwn(english, message) ? english[message] : message
    if (!args) return translation
    const template = Array.isArray(translation) ? translation[String(args.count) === '1' ? 0 : 1] : translation
    return template.replace(/\{(\w+)\}/g, (placeholder, key) => {
      if (!Object.hasOwn(args, key)) return placeholder
      const value = args[key]
      return isEnglish && typeof value === 'number' ? numbers.format(value) : String(value)
    })
  }
  const feedback = message => isEnglish && message ? translateFeedback(message, t) : message
  const list = values => values.map(value => t(value)).join(isEnglish ? ', ' : '、')
  return { language, t, feedback, list }
}

export const zhCN = createLocale('zh-CN')
const enUS = createLocale('en-US')
export const localeFor = language => language === 'en-US' ? enUS : zhCN
