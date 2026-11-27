const RTL_LANGUAGES = new Set(['ar', 'dv', 'fa', 'he', 'ku', 'ps', 'ur', 'yi'])

const FORM_COPY_KEYS = new Set([
  'closed_text',
  'content',
  'description',
  'help',
  'label',
  'max_submissions_reached_text',
  'name',
  'next_btn_text',
  'placeholder',
  'previous_btn_text',
  'submit_button_text',
  'text',
  'title',
])

function normalizeLanguage(language) {
  const normalized = String(language || '').trim().toLowerCase().replace('_', '-')
  return normalized ? normalized.split('-')[0] : null
}

function collectFormCopy(value, copy = []) {
  if (!value || typeof value !== 'object') return copy

  Object.entries(value).forEach(([key, child]) => {
    if (typeof child === 'string' && FORM_COPY_KEYS.has(key)) {
      copy.push(child.replace(/<[^>]*>/g, ' '))
      return
    }

    if (child && typeof child === 'object') collectFormCopy(child, copy)
  })

  return copy
}

export function inferHebrewOrEnglish(form) {
  const copy = collectFormCopy(form?.properties)
  FORM_COPY_KEYS.forEach((key) => {
    if (typeof form?.[key] === 'string') copy.push(form[key].replace(/<[^>]*>/g, ' '))
  })

  const readableCopy = copy.join(' ')
  const hebrewCount = (readableCopy.match(/[\u0590-\u05ff]/g) || []).length
  const latinCount = (readableCopy.match(/[a-z]/gi) || []).length

  if (hebrewCount >= Math.max(4, latinCount * 1.25)) return 'he'
  if (latinCount >= Math.max(4, hebrewCount * 1.25)) return 'en'
  return null
}

export function resolveFormLanguage(form) {
  const configuredLanguage = normalizeLanguage(form?.language)

  if (!configuredLanguage || configuredLanguage === 'he' || configuredLanguage === 'en') {
    return inferHebrewOrEnglish(form) || configuredLanguage || (form?.layout_rtl ? 'he' : 'en')
  }

  return configuredLanguage
}

export function resolveFormDirection(form) {
  return RTL_LANGUAGES.has(resolveFormLanguage(form)) ? 'rtl' : 'ltr'
}

/**
 * Document-level `lang` for a public form page.
 *
 * `resolveFormLanguage` has no signal to work with when the form is absent, so it
 * reports `en`. That is the right answer for an untitled form and the wrong one for
 * a page that has no form at all — a still-loading route, or a slug that resolved to
 * nothing and is rendering the Hebrew "form not found" page. Advertising `en` there
 * makes screen readers pronounce Hebrew copy as English.
 *
 * @param {object | null | undefined} form - the loaded form, or null when absent
 * @param {string} appLanguage - the app-wide language tag to fall back to
 * @returns {string}
 */
export function resolveDocumentLanguage(form, appLanguage) {
  return form ? resolveFormLanguage(form) : appLanguage
}

/**
 * Document-level `dir` for a public form page. Mirrors `resolveDocumentLanguage`:
 * without a form there is nothing to infer direction from, and defaulting to `ltr`
 * mis-renders bidirectional Hebrew copy.
 *
 * @param {object | null | undefined} form - the loaded form, or null when absent
 * @param {string} appDirection - the app-wide direction to fall back to
 * @returns {string}
 */
export function resolveDocumentDirection(form, appDirection) {
  return form ? resolveFormDirection(form) : appDirection
}