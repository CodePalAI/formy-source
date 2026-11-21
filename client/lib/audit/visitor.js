/**
 * Visitor identity for the platform event log.
 *
 * This is the thread that ties a row to the rows around it. Without it the
 * audit log is a pile of independent facts — "someone viewed pricing", "someone
 * registered" — and the question an operator actually asks ("did the person who
 * read the pricing page three times ever sign up?") has no answer. With it,
 * every row a browser produces, signed-in or not, shares one id.
 *
 * Deliberately *not* an identity in the personal sense: it is a random opaque
 * token, never derived from anything about the person, and it lives in the
 * first-party cookie jar so clearing cookies genuinely resets it. It answers
 * "same browser?" and nothing else.
 */

export const VISITOR_COOKIE = 'formy_visitor'
export const VISITOR_HEADER = 'X-Formy-Visitor'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

// Must stay in lockstep with RequestContext::visitorId() on the API, which
// rejects anything outside this shape rather than storing it.
const VALID = /^[A-Za-z0-9_-]{8,64}$/

/**
 * 32 chars of URL-safe randomness from the platform CSPRNG, with a
 * `Math.random` path only for environments that have no crypto at all (old
 * embedded webviews). Collision resistance here is a convenience, not a
 * security property — two visitors sharing an id would merge two journeys in a
 * report, which is a wrong answer but not a leak.
 */
export function generateVisitorId() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const size = 32
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : null

  if (cryptoApi?.getRandomValues) {
    const bytes = new Uint8Array(size)
    cryptoApi.getRandomValues(bytes)
    let out = ''
    for (let i = 0; i < size; i += 1) out += alphabet[bytes[i] % alphabet.length]
    return out
  }

  let out = ''
  for (let i = 0; i < size; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return out
}

export function isValidVisitorId(value) {
  return typeof value === 'string' && VALID.test(value)
}

/**
 * Read the cookie directly rather than through `useCookie`.
 *
 * `useCookie` snapshots at SSR and hydrates that value, so a browser that
 * receives a freshly minted id keeps reporting the stale one for the rest of
 * the page — which is precisely the window during which the first page view is
 * sent. Reading `document.cookie` at call time is always current.
 */
export function readVisitorId() {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null

  const match = document.cookie
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${VISITOR_COOKIE}=`))

  if (!match) return null

  const value = decodeURIComponent(match.slice(VISITOR_COOKIE.length + 1))
  return isValidVisitorId(value) ? value : null
}

/**
 * The id for this browser, creating and persisting one when absent.
 *
 * `SameSite=Lax` because the id must survive a return from an external checkout
 * or OAuth redirect — the exact journeys worth reconstructing. `Secure` is
 * conditional so local HTTP development still works; a cookie marked Secure is
 * silently dropped over plain HTTP, which would mint a new id on every page and
 * make every session one row long.
 */
export function ensureVisitorId() {
  if (typeof document === 'undefined') return null

  const existing = readVisitorId()
  if (existing) return existing

  const id = generateVisitorId()
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${VISITOR_COOKIE}=${id}; Max-Age=${ONE_YEAR_SECONDS}; path=/; SameSite=Lax${secure}`

  // Writing is not the same as storing: cookies can be blocked outright. Read
  // it back so callers get `null` instead of an id the server will never see.
  return readVisitorId()
}
