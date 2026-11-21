import { format, isValid, parseISO } from 'date-fns'
import he from 'date-fns/locale/he/index.js'
import { resolveComputedDisplay, shouldHumanizeComputed } from '../../../lib/forms/computed/timeDifference.js'
import { resolveFormLanguage } from '../../../lib/forms/form-language.js'
import { formatTimeOnlyValue } from '../../../lib/forms/time-only.js'
import { FORM_DATE_FORMAT } from '../../../lib/forms/date-format.js'
import { ltr } from '../../../lib/bidi.js'
import { escapeHtml } from '../../../lib/utils.js'
import { externalLinkEmail, externalLinkUrl, mailtoHref } from '../../../lib/forms/external-link-url.js'

// Singleton cache for formatter instances (keyed by form slug)
const formatterCache = new Map()

// Get or create a cached formatter instance for a form
export function getCachedFormatter(form, formData) {
  const cacheKey = form?.slug
  if (!cacheKey) {
    return new FormSubmissionFormatter(form, formData)
  }

  let formatter = formatterCache.get(cacheKey)
  if (!formatter) {
    formatter = new FormSubmissionFormatter(form, formData)
    formatterCache.set(cacheKey, formatter)
  } else {
    // Update form and formData for existing formatter
    formatter.updateData(form, formData)
  }

  return formatter
}

// Clear formatter cache (e.g., when navigating away from form)
export function clearFormatterCache(formSlug = null) {
  if (formSlug) {
    formatterCache.delete(formSlug)
  } else {
    formatterCache.clear()
  }
}

/**
 * A checkbox has no text of its own, so a mention of one has to be rendered as
 * a word. These are the fallback, used when nobody supplies translated labels —
 * the class is plain JavaScript with no Nuxt context, so it cannot reach i18n
 * itself and must be told. `useParseMention` does the telling.
 */
const DEFAULT_BOOLEAN_LABELS = Object.freeze({ yes: 'כן', no: 'לא' })

// buildSafeHtmlLink() of FormSubmissionFormatter.php: a mailto link has no
// opener or referrer to withhold.
function safeHtmlLink(href, label) {
  const rel = href.startsWith('mailto:') ? '' : ' rel="noopener noreferrer"'
  return `<a href="${escapeHtml(href)}"${rel}>${escapeHtml(label)}</a>`
}

// escapeHtmlValue() of FormSubmissionFormatter.php.
function escapeAnswerHtml(value) {
  if (Array.isArray(value)) return escapeHtml(value.join(', '))
  if (typeof value === 'boolean') return value ? '1' : '0'
  return escapeHtml(value)
}

export class FormSubmissionFormatter {
  constructor(form, formData) {
    this.form = form
    this.formData = formData
    this.createLinks = false
    this.outputStringsOnly = false
    this.showGeneratedIds = false
    this.datesIsoFormat = false
    this.isolateRtlUnsafe = false
    this.booleanLabels = DEFAULT_BOOLEAN_LABELS
  }

  updateData(form, formData) {
    this.form = form
    this.formData = formData
    // Reset configuration flags to default state for clean reuse
    this.createLinks = false
    this.outputStringsOnly = false
    this.showGeneratedIds = false
    this.datesIsoFormat = false
    this.isolateRtlUnsafe = false
    this.booleanLabels = DEFAULT_BOOLEAN_LABELS
  }

  setCreateLinks() {
    this.createLinks = true
    return this
  }

  /**
   * Reset alongside the other flags in `updateData`, so a cached formatter
   * reused for a form in another language cannot keep the previous labels.
   */
  setBooleanLabels(labels) {
    this.booleanLabels = { ...DEFAULT_BOOLEAN_LABELS, ...(labels || {}) }
    return this
  }

  setShowGeneratedIds() {
    this.showGeneratedIds = true
    return this
  }

  setOutputStringsOnly() {
    this.outputStringsOnly = true
    return this
  }

  setUseIsoFormatForDates() {
    this.datesIsoFormat = true
    return this
  }

  /**
   * Wrap direction-sensitive values (dates carrying a time, date ranges) in an
   * LTR isolate so they do not reverse on an RTL page.
   *
   * Opt-in on purpose: the output also feeds data sinks — payment amounts and
   * prefilled name/email fields — where an invisible control character would be
   * submitted along with the value. Only ask for it when rendering for display.
   */
  setIsolateRtlUnsafeValues() {
    this.isolateRtlUnsafe = true
    return this
  }

  /**
   * Isolate `value` when the caller asked for display-safe output.
   *
   * Applied to every formatted date, not only the shapes that provably reverse
   * on their own: a mention is substituted into arbitrary author-written copy,
   * so the neighbouring text is unknown and a bare value could still interact
   * with an adjacent number run. The isolate is invisible, so pinning
   * unconditionally costs nothing and removes the guesswork.
   */
  isolate(value) {
    return this.isolateRtlUnsafe ? ltr(value) : value
  }

  getFormattedData() {
    const formattedData = {}

    this.form.properties.forEach(field => {
      // 0 and false are answers, not blanks: a slider starts on 0 and a
      // checkbox is seeded to false, so a truthiness test drops them. Both
      // formatFieldValue and useParseMention already handle them - this is the
      // test that decides whether they ever get the chance to.
      const answer = this.formData[field.id]
      const isAnswered = answer !== undefined && answer !== null && answer !== ''

      if (!isAnswered && !this.fieldGeneratesId(field)) {
        return
      }

      const value = this.formatFieldValue(field, this.formData[field.id])
      formattedData[field.id] = value
    })

    return formattedData
  }

  formatFieldValue(field, value) {
    switch (field.type) {
      case 'url':
        // A url field with file_upload holds a stored file name, not a link.
        if (this.createLinks && !field.file_upload) {
          return this.formatUrlLink(value)
        }
        return value
      case 'email':
        return this.createLinks ? this.formatEmailLink(value) : value
      case 'checkbox':
        return value ? this.booleanLabels.yes : this.booleanLabels.no
      case 'date':
        return this.formatDateValue(field, value)
      case 'computed':
        return this.formatComputedValue(field, value)
      case 'people':
        return this.formatPeopleValue(value)
      case 'multi_select':
        return this.outputStringsOnly && Array.isArray(value) ? value.join(', ') : value
      case 'relation':
        return this.formatRelationValue(value)
      default:
        return Array.isArray(value) && this.outputStringsOnly ? value.join(', ') : value
    }
  }

  /**
   * The link HTML of FormSubmissionFormatter.php (formatUrlLink and
   * formatEmailLink): only what ExternalLinkSanitizer accepts becomes a link,
   * with the same sanitized string as href and label, and the rest is escaped
   * text. An answer is never interpolated into markup as it was sent.
   */
  formatUrlLink(value) {
    const url = externalLinkUrl(value)
    return this.isolate(url === null ? escapeAnswerHtml(value) : safeHtmlLink(url, url))
  }

  formatEmailLink(value) {
    const email = externalLinkEmail(value)
    return this.isolate(email === null ? escapeAnswerHtml(value) : safeHtmlLink(mailtoHref(email), email))
  }

  formatComputedValue(field, value) {
    if (!shouldHumanizeComputed(field)) {
      return value
    }

    // The raw seconds are the machine-readable truth; exports that need them
    // opt in via setUseIsoFormatForDates()-style raw modes, which computed
    // fields do not have. Every human-facing surface wants the humanised text.
    const locale = resolveFormLanguage(this.form)
    return resolveComputedDisplay(field, value, { locale }).text
  }

  formatDateValue(field, value) {
    if (this.datesIsoFormat) {
      return Array.isArray(value) 
        ? { start_date: value[0], end_date: value[1] || null }
        : value
    }

    if (field.time_only) {
      // A range has two endpoints and both are part of the answer; rendering
      // only the start disagreed with the server, which sends both.
      if (Array.isArray(value)) {
        const start = formatTimeOnlyValue(value[0], field.time_format)
        const end = value[1] ? formatTimeOnlyValue(value[1], field.time_format) : ''
        return end ? `${this.isolate(start)} - ${this.isolate(end)}` : this.isolate(start)
      }
      return this.isolate(formatTimeOnlyValue(value, field.time_format))
    }

    const timeFormat = field.with_time ? (String(field.time_format) === '24' ? 'HH:mm' : 'hh:mm a') : ''
    const fullFormat = `${FORM_DATE_FORMAT}${timeFormat ? ' ' + timeFormat : ''}`
    // A date field does not guarantee a date: a hand-built prefill link
    // (`?date=17/10/2026`), or a field switched from text keeps what it had.
    // `format` throws on an invalid date, and this formats every answer for
    // every mention, so one such answer blanked each mention block on the page.
    // Show what is stored instead, as the API formatter does.
    const formatDate = (raw) => {
      const date = typeof raw === 'string' ? parseISO(raw) : null
      if (date && isValid(date)) return format(date, fullFormat, { locale: he })
      return raw === null || raw === undefined ? '' : String(raw)
    }

    if (Array.isArray(value)) {
      const start = formatDate(value[0])
      const end = value[1] ? formatDate(value[1]) : null
      // Isolate each endpoint rather than the pair (same convention as
      // `OpenDate.vue` and the API formatter): each date then stays internally
      // left-to-right while the phrase itself still follows the RTL context, so
      // a Hebrew reader meets the start date first.
      return end ? `${this.isolate(start)} - ${this.isolate(end)}` : this.isolate(start)
    }

    return this.isolate(formatDate(value))
  }

  formatPeopleValue(value) {
    if (!value) return []
    const people = Array.isArray(value) ? value : [value]
    return this.outputStringsOnly ? people.map(p => p.name).join(', ') : people
  }

  formatRelationValue(value) {
    if (!value) return []
    const relations = Array.isArray(value) ? value : [value]
    const formatted = relations.map(r => r.title || 'ללא כותרת')
    return this.outputStringsOnly ? formatted.join(', ') : formatted
  }

  fieldGeneratesId(field) {
    return this.showGeneratedIds && (field.generates_auto_increment_id || field.generates_uuid)
  }
}
