import { REDACTED_QUERY_KEYS } from '../audit/redact.js'
import { CREDENTIAL_PATH_PREFIXES } from './credential-routes.js'

const REDACTED = '[redacted]'
const PREFIX_PATTERN = CREDENTIAL_PATH_PREFIXES
  .map((prefix) => prefix.replace(/^\/+|\/+$/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|')
const CREDENTIAL_PATH_RE = new RegExp(`(^|[\\s"'(<>=])((?:https?:\\/\\/[^\\s"'()<>?#]+)?\\/(?:api\\/)?(?:${PREFIX_PATTERN})\\/)([^\\s"'()<>/?#]+)`, 'gi')
const QUERY_RE = new RegExp(`([?&](?:${REDACTED_QUERY_KEYS.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})=)([^&#\\s"'()<>]+)`, 'gi')

// A public form's own query can carry answers: bulk-send and hand-built prefill
// links put a respondent's name, phone or email there, keyed by field id, and an
// edit link carries the key to a stored response. Sentry records the page URL on
// every event, so only campaign and routing values survive; the keys stay, so a
// report still shows that a prefilled link was used.
const PUBLIC_FORM_URL_RE = /((?:https?:\/\/[^\s"'()<>?#]+)?\/forms\/[A-Za-z0-9_-]+)\?([^#\s"'()<>]*)/g
const PUBLIC_FORM_PATH_RE = /\/forms\/[A-Za-z0-9_-]+(?:[?#]|$)/
const KEPT_FORM_QUERY_KEY = /^(?:utm_[a-z_]+|ref|template|embed|iframe)$/i

function keptFormQueryKey(key) {
  let name = key
  try { name = decodeURIComponent(key) } catch { /* keep the raw key */ }
  return KEPT_FORM_QUERY_KEY.test(name)
}

function scrubFormQueryPairs(query) {
  return query.split('&').map((pair) => {
    const separator = pair.indexOf('=')
    if (separator < 0) return pair
    return keptFormQueryKey(pair.slice(0, separator)) || pair.slice(separator + 1) === REDACTED
      ? pair
      : `${pair.slice(0, separator)}=${REDACTED}`
  }).join('&')
}

function scrubPublicFormQuery(value) {
  return value.replace(PUBLIC_FORM_URL_RE, (_match, path, query) => `${path}?${scrubFormQueryPairs(query)}`)
}

function scrubFormQueryParams(query) {
  if (typeof query === 'string') {
    return query.startsWith('?') ? `?${scrubFormQueryPairs(query.slice(1))}` : scrubFormQueryPairs(query)
  }
  if (Array.isArray(query)) {
    return query.map((pair) => (Array.isArray(pair) && !keptFormQueryKey(String(pair[0])) ? [pair[0], REDACTED] : pair))
  }
  if (query && typeof query === 'object') {
    return Object.fromEntries(Object.entries(query).map(([key, value]) => [key, keptFormQueryKey(key) ? value : REDACTED]))
  }
  return query
}

const isPublicFormPath = (value) => typeof value === 'string' && PUBLIC_FORM_PATH_RE.test(value)
const SPAN_PATH_KEYS = ['url.path', 'http.target', 'url.full', 'http.url']
const SPAN_QUERY_KEYS = ['url.query', 'http.query']

// An emailed "continue later" link carries the key to a saved draft in its
// fragment (`/forms/<slug>#resume=<token>`). The form page takes it out of the
// address on arrival, but the SDK has already seen the URL by then: its
// navigation breadcrumb for that replaceState records where it came from.
const RESUME_KEY_RE = /((?:[#&]|%23|%26)resume(?:=|%3D))[A-Za-z0-9_-]+/gi
const RESUME_LINK_RE = /\/forms\/[A-Za-z0-9_-]+[^#\s"'()<>]*#(?:[^#\s"'()<>]*&)?resume=/i

/**
 * A server event also carries a request's query apart from its URL: as
 * `request.query_string`, and as the `url.query` / `http.query` attributes of
 * the request's span. Neither holds the `/forms/<slug>` path that the string
 * scrub keys on, so for a public form request they are scrubbed here by the
 * same rule. Mutates and returns the event; run it on scrubCredentialUrls'
 * copy.
 */
export function scrubPublicFormRequestQuery(event) {
  if (!event || typeof event !== 'object') return event

  const request = event.request
  if (request && typeof request === 'object' && request.query_string !== undefined && isPublicFormPath(request.url)) {
    request.query_string = scrubFormQueryParams(request.query_string)
  }

  const spans = [event.contexts?.trace, ...(Array.isArray(event.spans) ? event.spans : [])]
  spans.forEach((span) => {
    const data = span?.data
    if (!data || typeof data !== 'object' || !SPAN_PATH_KEYS.some((key) => isPublicFormPath(data[key]))) return
    SPAN_QUERY_KEYS.forEach((key) => {
      if (typeof data[key] === 'string') data[key] = scrubFormQueryParams(data[key])
    })
  })

  return event
}

/**
 * Whether a public form URL carries values in its own query that are not
 * campaign or routing keys: the answers a prefill or bulk-send link put there.
 * An emailed "continue later" link counts too: its fragment is the key to a
 * saved draft.
 */
export function publicFormUrlCarriesAnswers(value) {
  if (RESUME_LINK_RE.test(String(value || ''))) return true
  const match = String(value || '').match(/\/forms\/[A-Za-z0-9_-]+\?([^#\s"'()<>]*)/)
  if (!match) return false

  return match[1].split('&').some((pair) => {
    const separator = pair.indexOf('=')
    if (separator < 0 || separator === pair.length - 1) return false
    let name = pair.slice(0, separator)
    try { name = decodeURIComponent(name) } catch { /* keep the raw key */ }
    return !KEPT_FORM_QUERY_KEY.test(name)
  })
}

export function scrubCredentialUrlString(value) {
  return scrubPublicFormQuery(String(value || '')
    .replace(CREDENTIAL_PATH_RE, `$1$2${REDACTED}`)
    .replace(QUERY_RE, `$1${REDACTED}`)
    .replace(RESUME_KEY_RE, `$1${REDACTED}`))
}

function isPlainObject(value) {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/*
 * Only strings, arrays and plain objects are rewritten. Sentry normalizes an
 * event to plain data before `beforeSend`/`beforeSendTransaction`, so those
 * hooks see everything. A raw breadcrumb can still hold class instances (DOM
 * nodes, errors, reactive components in console arguments); walking those is
 * expensive and would flatten them, and the event-level hooks scrub their
 * normalized form anyway.
 */
export function scrubCredentialUrls(value, seen = new WeakMap()) {
  if (typeof value === 'string') return scrubCredentialUrlString(value)
  if (!value || typeof value !== 'object') return value
  if (seen.has(value)) return seen.get(value)

  if (Array.isArray(value)) {
    const next = []
    seen.set(value, next)
    value.forEach((item, index) => { next[index] = scrubCredentialUrls(item, seen) })
    return next
  }

  if (!isPlainObject(value)) return value

  const next = {}
  seen.set(value, next)
  Object.keys(value).forEach((key) => {
    next[key] = scrubCredentialUrls(value[key], seen)
  })
  return next
}
