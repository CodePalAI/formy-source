const RTL_LOCALES = new Set(['ar', 'he', 'fa', 'ur'])

/**
 * Pure helper used by `useAppDirection`. Exported for unit tests.
 *
 * @param {string | null | undefined} locale - active i18n locale code (e.g. 'he', 'en')
 * @param {string | null | undefined} defaultDirection - fallback direction when locale is empty
 * @returns {boolean}
 */
export function resolveIsRtl(locale, defaultDirection) {
  if (locale) {
    const normalizedLocale = String(locale).trim().toLowerCase().replace('_', '-').split('-')[0]
    return RTL_LOCALES.has(normalizedLocale)
  }

  return String(defaultDirection || '').toLowerCase() === 'rtl'
}

/**
 * Pure helper used by `useAppDirection`. Exported for unit tests.
 *
 * Maps the active i18n locale onto the value used for the document `lang`
 * attribute. Hebrew is expanded to the regional tag `he-IL` because Formy
 * serves an Israeli audience.
 *
 * @param {string | null | undefined} locale - active i18n locale code (e.g. 'he', 'en')
 * @returns {string}
 */
export function resolveAppLanguage(locale) {
  const normalizedLocale = String(locale || 'he').replace('_', '-')
  return normalizedLocale.toLowerCase() === 'he' ? 'he-IL' : normalizedLocale
}

/**
 * Pure helper used by `useAppDirection`. Exported for unit tests.
 *
 * A "back" affordance points toward the start of the reading order, which is
 * the right in Hebrew and the left in English. Hard-coding a left arrow makes
 * the button point *forward* for the Israeli audience that is the default.
 * Place it before the label (the leading slot) so it points away from the text.
 *
 * @param {boolean} isRtl
 * @returns {string} heroicons name
 */
export function resolveBackIcon(isRtl) {
  return isRtl ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'
}

/**
 * Forward arrows belong after the label (the trailing slot) and point toward
 * the end of the reading order: left in RTL, right in LTR.
 *
 * @param {boolean} isRtl
 * @returns {string} heroicons name
 */
export function resolveForwardIcon(isRtl) {
  return isRtl ? 'i-heroicons-arrow-left' : 'i-heroicons-arrow-right'
}

export function useAppDirection() {
  const config = useRuntimeConfig()
  const { locale } = useI18n()

  const isRtl = computed(() => resolveIsRtl(locale.value, config.public.defaultDirection))

  const direction = computed(() => (isRtl.value ? 'rtl' : 'ltr'))

  const language = computed(() => resolveAppLanguage(locale.value))

  const backIcon = computed(() => resolveBackIcon(isRtl.value))
  const forwardIcon = computed(() => resolveForwardIcon(isRtl.value))

  return {
    direction,
    isRtl,
    language,
    backIcon,
    forwardIcon,
  }
}
