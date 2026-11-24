/**
 * Carries a partner or referral link's ref (`?ref=partner_<code>` or
 * `?ref=referral_<code>`) from the page the link opened to the signup request.
 *
 * A CTA ref only has to survive one click, from the button to `/register`. A
 * partner link usually lands on a marketing page, where the server 301s
 * `?ref=` away to keep the canonical URL clean (handing a credited ref over as
 * `#ref=<ref>`), and the visitor's next click on any CTA would replace the
 * partner's ref with the CTA's own (`home_hero`), leaving the partner
 * uncredited. So the newest credited ref seen in this tab
 * is kept in `sessionStorage`, and the signup request sends it in place of a
 * CTA ref.
 *
 * Scope is deliberately small: the code from the URL the visitor clicked, kept
 * for this tab only and gone when it closes. No cookie, no identifier, nothing
 * read by any third party. Storage that throws (private modes, blocked
 * storage) degrades to the URL-only behaviour.
 */
import { creditedSignupRef, signupRefPayload } from './signup-ref.js'

export const CREDITED_REF_STORAGE_KEY = 'formy_credited_ref'

function sessionStore(storage) {
  if (storage !== undefined) return storage
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** The credited ref named by a `ref` query value (string or repeated array), or null. */
export function creditedRefFromQuery(value) {
  const values = (Array.isArray(value) ? value : [value]).filter(item => typeof item === 'string')
  return values.length === 1 ? creditedSignupRef(values[0]) : null
}

/** Keep the query's credited ref for this tab. Returns the ref kept, or null. */
export function rememberCreditedRef(queryValue, storage) {
  const ref = creditedRefFromQuery(queryValue)
  const store = sessionStore(storage)
  if (!ref || !store) return null
  try {
    store.setItem(CREDITED_REF_STORAGE_KEY, ref)
    return ref
  } catch {
    return null
  }
}

/**
 * The credited ref in a `#ref=<ref>` fragment, which the server leaves when it
 * strips `?ref=` from a marketing URL (lib/seo/internal-ref.js), or null.
 */
export function creditedRefFromHash(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#ref=')) return null
  try {
    return creditedSignupRef(decodeURIComponent(hash.slice(5)))
  } catch {
    return null
  }
}

/**
 * Keep the credit from a location's query or `#ref=` fragment. Returns the ref
 * kept, or null. The caller clears the fragment through the router.
 */
export function rememberCreditedRefFromLocation(location, storage) {
  if (!location) return null
  const fromHash = creditedRefFromHash(location.hash)
  const query = new URLSearchParams(location.search || '').getAll('ref')
  return rememberCreditedRef(fromHash ?? (query.length ? query : null), storage)
}

/** The credited ref kept for this tab, or null. */
export function carriedCreditedRef(storage) {
  const store = sessionStore(storage)
  if (!store) return null
  try {
    return creditedSignupRef(store.getItem(CREDITED_REF_STORAGE_KEY))
  } catch {
    return null
  }
}

/**
 * The `signup_ref` to send for a signup page whose `ref` query is `queryValue`.
 *
 * A credited ref on the signup URL itself wins, then the one carried for this
 * tab, then the raw CTA ref (`signupRefPayload`, which the server classifies).
 */
export function signupRefForRequest(queryValue, storage) {
  return creditedRefFromQuery(queryValue)
    ?? carriedCreditedRef(storage)
    ?? signupRefPayload(queryValue)
}

/** `signupRefForRequest` for a location search string such as `window.location.search`. */
export function signupRefForSearch(search, storage) {
  const refs = typeof search === 'string' ? new URLSearchParams(search).getAll('ref') : []
  return signupRefForRequest(refs.length ? refs : null, storage)
}
