/**
 * The marketing CTA that led to a signup, sent with every signup request as
 * `signup_ref` and recorded server-side on the user
 * (`api/app/Service/Acquisition/SignupRefAttribution.php`).
 *
 * Marketing CTAs link to `/register?ref=<name>`. The server is the source of
 * truth for what is kept: it canonicalises allowlisted refs and records the rest
 * as `other_recorded`, so the client forwards the raw query value untouched.
 * `normalizeSignupRef` mirrors the server's allowlist only to decide whether a
 * ref is worth carrying across the login ↔ register hop.
 *
 * No cookie or storage is involved for CTA refs: the value lives in the URL
 * the visitor clicked and in the signup request, the same posture as
 * first-touch acquisition (`useAttribution`). Partner and referral refs are
 * the one exception, carried for the browser tab's session by
 * `credited-ref.js` so they survive the marketing pages between the link and
 * the signup.
 */

export const SIGNUP_REF_MAX_LENGTH = 96

/**
 * Families that credit a person rather than name a CTA: `partner_<code>` for
 * professionals who refer their clients and `referral_<code>` for customers
 * who invite customers. They outrank a CTA ref at signup (see
 * `credited-ref.js`), because a partner is credited for the visit, not for
 * the button the visitor pressed last.
 */
export const CREDITED_FAMILIES = Object.freeze(['partner', 'referral'])

const PAYLOAD_MAX_LENGTH = 256
const PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/
const FAMILIES = new Set([
  'about', 'ai', 'badge', 'blog', 'changelog', 'compare', 'customers', 'developers', 'features', 'forms', 'guide', 'guides', 'help', 'home', 'integrations', 'israeli',
  'landing', 'open', 'pricing', 'solution', 'solutions', 'survey',
  'templates', 'tools', 'usecase', 'welcome',
  ...CREDITED_FAMILIES,
])

/**
 * The canonical ref (lowercase, `-` folded to `_`) for allowlisted input, or null.
 */
export function normalizeSignupRef(value) {
  if (typeof value !== 'string') return null
  const ref = value.trim().toLowerCase().replaceAll('-', '_')
  if (!ref || ref.length > SIGNUP_REF_MAX_LENGTH || !PATTERN.test(ref)) return null
  return FAMILIES.has(ref.split('_')[0]) ? ref : null
}

/**
 * The canonical ref when it credits a partner or a referring customer and
 * names one (`partner_<code>`, not a bare `partner`), or null.
 */
export function creditedSignupRef(value) {
  const ref = normalizeSignupRef(value)
  if (!ref || !ref.includes('_')) return null
  return CREDITED_FAMILIES.includes(ref.split('_')[0]) ? ref : null
}

/**
 * The `signup_ref` request value for a `ref` query value (string, repeated
 * array, or absent). Absent is null, which the server records as `none`:
 * the signup page carried no ref.
 */
export function signupRefPayload(value) {
  const values = (Array.isArray(value) ? value : [value]).filter(item => typeof item === 'string')
  if (!values.length) return null
  const raw = values.join(',')
  return raw === '' ? null : raw.slice(0, PAYLOAD_MAX_LENGTH)
}

/**
 * The `ref` from a location search string such as `window.location.search`.
 */
export function signupRefFromSearch(search) {
  if (typeof search !== 'string') return null
  return signupRefPayload(new URLSearchParams(search).getAll('ref'))
}
