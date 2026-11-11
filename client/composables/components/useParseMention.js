import { getCachedFormatter } from '~/components/forms/components/FormSubmissionFormatter'
import { renderMentionFallbacks } from '~/lib/forms/mention-text'

export { renderMentionFallbacks }

// Cache for parsed mention results keyed by content + formData hash
const mentionCache = new Map()
const MAX_CACHE_SIZE = 100

/**
 * Generate a simple hash for cache key based on content and relevant form data values
 */
function generateCacheKey(content, formattedData, mentionFieldIds) {
  // Only include values for fields that are actually mentioned in the content
  const relevantValues = mentionFieldIds.map(id => {
    const value = formattedData[id] ?? ''
    return `${id}:${value}`
  }).join('|')
  return `${content}::${relevantValues}`
}

/**
 * A mentioned checkbox has to be rendered as a word, and the formatter is a
 * plain class with no Nuxt context to reach i18n from. Everything below the SSR
 * guard is client-only, so `useNuxtApp()` resolves here — but a mention is core
 * to how a form reads, and a translation lookup is a nicety, so a failure falls
 * back to the formatter's own defaults rather than taking the content down.
 */
function booleanLabels() {
  try {
    const t = useNuxtApp().$i18n?.t
    if (typeof t !== 'function') return null
    return { yes: t('forms.toggle.yes'), no: t('forms.toggle.no') }
  } catch {
    return null
  }
}

/**
 * Extract mention field IDs from content without full DOM parsing
 * Uses regex for quick extraction - faster than DOMParser for cache key generation
 */
function extractMentionFieldIds(content) {
  const fieldIds = []
  const regex = /mention-field-id="([^"]+)"/g
  let match
  while ((match = regex.exec(content)) !== null) {
    fieldIds.push(match[1])
  }
  return fieldIds
}

/**
 * Parse content and replace mention placeholders with actual form values.
 * Uses caching to avoid re-parsing unchanged content.
 *
 * SSR Behavior: Returns original content on server-side since DOMParser is
 * browser-only. A component that renders on the server should show
 * `renderMentionFallbacks(content)` until it has mounted and only then call
 * this, as TextBlock does — Vue does not patch `v-html` while hydrating.
 *
 * @param {string} content - HTML content potentially containing mention spans
 * @param {boolean} mentionsAllowed - Whether to process mentions
 * @param {Object} form - Form object with slug and properties
 * @param {Object} formData - Current form field values
 * @param {Object} [options]
 * @param {boolean} [options.forDisplay=false] - Isolate direction-sensitive
 *   values (dates with a time, date ranges) so they read correctly on an RTL
 *   page. Off by default: the result also feeds payment amounts and prefilled
 *   name/email fields, which must not carry invisible control characters.
 * @returns {string} Processed content with mentions replaced by values
 */
export function useParseMention(content, mentionsAllowed, form, formData, options = {}) {
  // Early return for disabled mentions or missing dependencies
  if (!mentionsAllowed || !form || !formData) {
    return content
  }

  // Early return for null/undefined only (0 and false are valid values)
  if (content == null) {
    return content
  }

  // Coerce non-string content (e.g. numeric payment amounts) — mentions only exist in strings
  if (typeof content !== 'string') {
    return String(content)
  }

  if (!content) {
    return content
  }

  // SSR guard: DOMParser is browser-only API
  // During SSR, return original content to avoid hydration mismatch
  // The client will re-process after hydration with actual formData
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return content
  }

  // Quick check: if no mentions in content, return as-is (avoid DOM parsing overhead)
  if (!content.includes('mention-field-id')) {
    return content
  }

  const formatter = getCachedFormatter(form, formData)
    .setOutputStringsOnly()
    .setBooleanLabels(booleanLabels())
  if (options.forDisplay) formatter.setIsolateRtlUnsafeValues()
  const formattedData = formatter.getFormattedData()

  // Generate cache key based on content and only the relevant field values
  const mentionFieldIds = extractMentionFieldIds(content)
  const cacheKey = generateCacheKey(content, formattedData, mentionFieldIds)

  // Return cached result if available
  if (mentionCache.has(cacheKey)) {
    return mentionCache.get(cacheKey)
  }

  // Parse and process mentions
  const parser = new DOMParser()
  const doc = parser.parseFromString(content, 'text/html')
  const mentionElements = doc.querySelectorAll('[mention], [mention=""]')

  mentionElements.forEach(element => {
    const fieldId = element.getAttribute('mention-field-id')
    const fallback = element.getAttribute('mention-fallback')

    const value = formattedData[fieldId]

    // Check if value is "empty" - null, undefined, or empty string
    // Note: 0 and false are valid values that should be rendered
    const isEmpty = value === undefined || value === null || value === ''

    if (!isEmpty) {
      if (Array.isArray(value)) {
        element.textContent = value.join(', ')
      } else if (typeof value === 'boolean') {
        // Render booleans in a user-friendly way
        element.textContent = value ? 'כן' : 'לא'
      } else {
        // String, number (including 0), etc.
        element.textContent = String(value)
      }
    } else if (fallback) {
      element.textContent = fallback
    } else {
      // Show empty string instead of removing to avoid layout shifts
      // and gracefully handle deleted fields
      element.textContent = ''
    }
  })

  const result = doc.body.innerHTML

  // Cache the result with LRU-style eviction
  if (mentionCache.size >= MAX_CACHE_SIZE) {
    // Remove oldest entry (first key in Map iteration order)
    const firstKey = mentionCache.keys().next().value
    mentionCache.delete(firstKey)
  }
  mentionCache.set(cacheKey, result)

  return result
}

/**
 * Clear the mention parsing cache.
 * Called when navigating away from forms to prevent memory leaks.
 */
export function clearMentionCache() {
  mentionCache.clear()
}
