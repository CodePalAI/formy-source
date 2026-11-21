import { parseTimestamp } from './timestamps.js'

export const hash = (str, seed = 0) => {
  let h1 = 0xdeadbeef ^ seed,
    h2 = 0x41c6ce57 ^ seed
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }

  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909)

  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

export const generateUUID = () => {
  let d = new Date().getTime() // Timestamp
  let d2 =
    (typeof performance !== "undefined" &&
      performance.now &&
      performance.now() * 1000) ||
    0 // Time in microseconds since page-load or 0 if unsupported
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    let r = Math.random() * 16 // random number between 0 and 16
    if (d > 0) {
      // Use timestamp until depleted
      r = (d + r) % 16 | 0
      d = Math.floor(d / 16)
    } else {
      // Use microseconds since page-load if supported
      r = (d2 + r) % 16 | 0
      d2 = Math.floor(d2 / 16)
    }
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/*
 * Url and domain related utils
 */

/**
 * Returns the appUrl with the given path appended.
 * @param path
 * @returns {string}
 */
export const appUrl = (path = "/") => {
  let baseUrl = useRuntimeConfig().public.appUrl
  if (!baseUrl) {
    console.warn("appUrl not set in runtimeConfig")
    return path
  }

  if (path.startsWith("/")) {
    path = path.substring(1)
  }

  if (!baseUrl.endsWith("/")) {
    baseUrl += "/"
  }

  return baseUrl + path
}

/**
 * SSR compatible function to get current host
 * @param path
 * @returns {string}
 */
export const getHost = function () {
  if (import.meta.server) {
    return (
      getDomain(useNuxtApp().ssrContext?.event.context.siteConfigNitroOrigin) ||
      useNuxtApp().ssrContext?.event.node.req.headers.host
    )
  } else {
    return window.location.host
  }
}

/**
 * Extract domain from url
 * @param url
 * @returns {*}
 */
export const getDomain = function (url) {
  if (!url || url.includes("localhost")) return "localhost"
  try {
    if (!url.startsWith("http")) url = "https://" + url
    return new URL(url).hostname
  } catch {
    return url
  }
}

/**
 * Return a safe href for an externally-sourced URL (e.g. a captured
 * acquisition referrer or landing page rendered as an anchor in the admin
 * backoffice), or `null` when the value is empty or unsafe.
 *
 * Allowed: same-origin relative paths (starting with a single `/`), absolute
 * http(s) URLs, and scheme-less domain shorthands (assumed https). Everything
 * else — `javascript:`, `data:`, `vbscript:` and unparseable values — returns
 * `null` so the caller renders plain text instead of a link (OWASP A03).
 *
 * @param {string|null|undefined} raw
 * @returns {string|null}
 */
export const sanitizeExternalUrl = function (raw) {
  const value = (raw || "").trim()
  if (!value) return null

  // Same-origin relative paths (landing pages like "/features/x"), but not
  // protocol-relative "//host" URLs.
  if (value.startsWith("/") && !value.startsWith("//")) return value

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value)
  let candidate = value
  if (!hasScheme) {
    if (/^[^\s/]+\.[^\s]+$/.test(value)) {
      candidate = `https://${value}`
    } else {
      return null
    }
  }

  try {
    const parsed = new URL(candidate)
    return ["http:", "https:"].includes(parsed.protocol.toLowerCase())
      ? candidate
      : null
  } catch {
    return null
  }
}

/**
 * Returns true if the app is running on a custom domain, false otherwise.
 * @returns {boolean}
 */
export const customDomainUsed = function () {
  const config = useRuntimeConfig()
  if (!useFeatureFlag('custom_domains')) return false
  const appDomain = getDomain(config.public.appUrl)
  const host = getHost()

  return host !== appDomain && getDomain(host) !== appDomain
}

// Where a form's owner-written scripts may run: on the form's own custom
// domain, or on a self-hosted instance that allows custom code.
export const selfHostedCustomCodeAllowed = function () {
  return !!useFeatureFlag('self_hosted', false) && !!useFeatureFlag('custom_code.enable_self_hosted', false)
}

export const ownerScriptsAllowed = function () {
  return customDomainUsed() || selfHostedCustomCodeAllowed()
}

export const mentionAsText = (content) => {
  if (!content) return ''
  
  // Parse the content and style mentions
  return content.replace(
    /<span\s+mention-field-id="([^"]+)"\s+mention-field-name="([^"]+)"[^>]*>([^<]+)<\/span>/g,
    (match, fieldId, fieldName, text) => {
      return `${text}`
    }
  )
  .replace(/<br\s*\/?>/gi, '\n') // Convert <br> tags to newlines
  .replace(/<\/p>/gi, '\n') // Convert closing </p> tags to newlines
  .replace(/<p[^>]*>/gi, '') // Remove opening <p> tags
  .replace(/<\/div>/gi, '\n') // Convert closing </div> tags to newlines  
  .replace(/<div[^>]*>/gi, '') // Remove opening <div> tags
  .replace(/<[^>]*>/g, '') // Remove all other HTML tags
}

// Formy: Hebrew-only product mode. The dashboard renders engagement
// counters (views / submissions) inside `<bdi>` wrappers in a Hebrew RTL
// context, so we use `Intl.NumberFormat` with the he-IL locale and
// `notation: 'compact'` to produce native Hebrew abbreviations
// (e.g. "‏1.5K", "‏1.2 אלף", "‏3 מיליון") instead of the upstream
// English "k"/"m" suffixes.
const compactNumberFormatter = (() => {
  try {
    return new Intl.NumberFormat('he-IL', {
      notation: 'compact',
      compactDisplay: 'short',
      maximumFractionDigits: 1,
    })
  } catch {
    return null
  }
})()

export function formatNumber(num) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return num
  if (num < 1000) return num
  if (compactNumberFormatter) {
    return compactNumberFormatter.format(num)
  }
  // Defensive fallback: environments without Intl compact notation. Keeps
  // the abbreviation Hebrew-friendly using the Hebrew letter `א` (eleph)
  // for thousands and `מ` (million) for millions.
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'מ'
  }
  return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'א'
}

const normalizeLocale = (locale) => {
  if (!locale) return 'he-IL'

  const normalizedLocale = String(locale).trim()
  if (normalizedLocale.toLowerCase() === 'he') return 'he-IL'

  return normalizedLocale
}

const getDefaultFormattingLocale = () => {
  try {
    return normalizeLocale(useRuntimeConfig().public.defaultLocale)
  } catch {
    return 'he-IL'
  }
}

export function formatNumberWithCommas(num, locale = null) {
  if (typeof num !== 'number') {
    return num
  }

  return num.toLocaleString(normalizeLocale(locale) || getDefaultFormattingLocale())
}

/**
 * Localized date-time. **Bidi contract:** with no `options` the `he-IL` output
 * is `1.4.2025, 12:15:00` — two all-numeric runs joined by a neutral, which
 * reverses under an RTL base direction. Callers using the bare form must render
 * the result inside `dir="ltr"` (or pass it through `lib/bidi.js`'s `ltr()`).
 * Option sets that name the month (`dateStyle: 'medium'`, `month: 'short'`)
 * emit a strong Hebrew character and order correctly on their own.
 */
export function formatDateTime(value, locale = null, options = {}) {
  const date = parseTimestamp(value)
  if (!date) return ''

  return date.toLocaleString(normalizeLocale(locale) || getDefaultFormattingLocale(), options)
}

export function cleanQuotes(str) {
  if (!str) return ''
  return str.replace(/^"|"$/g, '')
}

/**
 * Escape user-provided text before string interpolation into HTML.
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Shuffles an array
 * @param {Array} array - The array to shuffle
 * @returns {Array} - A new shuffled array
 */
export const shuffleArray = (array) => {
  const shuffled = [...array]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}
