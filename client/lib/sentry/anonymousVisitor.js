/**
 * A random id for one browser visit with no signed-in account.
 *
 * Sentry counts "users affected" by `user.id`, and when an event carries none
 * it falls back to the IP address. Every browser event reaches Sentry through
 * our `/_e` tunnel, so the only IP it ever sees is our own NAT gateway: every
 * respondent in the world counted as one "user", at an address that reads like
 * a real visitor. FORMY-PHP-2J's "same respondent IP" was that gateway.
 *
 * So a visitor with no account gets `anon:<uuid>`: random, kept in
 * sessionStorage for this tab only, and gone when the tab closes. It counts
 * visits, not people. Nothing about the device, browser or network goes into
 * it, and no cookie or localStorage holds it. Signed-in owners keep their
 * account id (lib/sentry/userContext.js decides which applies).
 *
 * Where storage is blocked (Safari with cookies disabled, some sandboxed
 * embeds) the id lives in memory for the page instead, so a reload counts as a
 * new visit there.
 */
import { readStorageItem, writeStorageItem } from '../browser/safe-storage.js'

export const ANONYMOUS_VISITOR_KEY = 'formy:sentry-visit-id'

const STORED_ID = /^anon:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

let pageId = null

// `crypto.randomUUID` exists only in a secure context, which a form embedded
// in an http:// page is not. Never Math.random: an id that repeats across
// visitors would merge them.
function randomUuid() {
  const crypto = globalThis.crypto
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID()
  if (typeof crypto?.getRandomValues !== 'function') return null
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * @returns {string|null} `anon:<uuid>` for this visit, or `null` when the
 *   browser has no cryptographic randomness at all.
 */
export function anonymousVisitorId() {
  const stored = readStorageItem('session', ANONYMOUS_VISITOR_KEY)
  if (stored && STORED_ID.test(stored)) return stored

  if (!pageId) {
    const uuid = randomUuid()
    if (!uuid) return null
    pageId = `anon:${uuid.toLowerCase()}`
  }

  writeStorageItem('session', ANONYMOUS_VISITOR_KEY, pageId)
  return pageId
}

/** The Sentry user for a visitor with no account, or `null`. */
export function anonymousVisitorUser() {
  const id = anonymousVisitorId()
  return id ? { id } : null
}
