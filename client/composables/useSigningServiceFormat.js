import { unref } from 'vue'
import { formatAbsolute, formatRelative } from '~/lib/backoffice/time.js'

/**
 * Wording shared by every part of the signing-service console: enum codes the
 * API returns become labels, and timestamps become words. A code this console
 * has no label for is shown as the code itself rather than hidden, because an
 * operator investigating an incident needs to see what the server said.
 */
export function useSigningServiceFormat() {
  const { t, locale } = useI18n()
  const base = 'admin.signing_service'

  function label(key, params) {
    return t(`${base}.${key}`, params)
  }

  function enumLabel(group, value, fallback = value) {
    if (value === null || value === undefined || value === '') return ''
    const key = `${base}.enums.${group}.${value}`
    const translated = t(key)
    return translated === key ? String(fallback) : translated
  }

  function currentLocale() {
    return unref(locale) === 'en' ? 'en' : 'he'
  }

  function absolute(value, options = {}) {
    return formatAbsolute(value, { locale: currentLocale(), ...options })
  }

  function relative(value, now = Date.now()) {
    return formatRelative(value, { locale: currentLocale(), now, justNow: t('admin.backoffice.list.just_now') })
  }

  function number(value) {
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) return ''
    return new Intl.NumberFormat(currentLocale() === 'en' ? 'en-US' : 'he-IL').format(numeric)
  }

  return { t, label, enumLabel, absolute, relative, number, locale }
}
