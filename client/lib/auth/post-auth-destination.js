import { normalizeIntendedUrl } from './intended-url'
import { normalizeCheckoutPlan, normalizeTemplateSlug, normalizeTemplateRef } from './template-intent'
import { defaultEntryDestination } from './default-entry'
import { isMcpAuthDestination } from '../mcp/privacy.js'
import { GUEST_AI_CLAIM_PATH } from '../forms/guest-ai-capability.js'
export { normalizeCheckoutPlan, normalizeTemplateSlug } from './template-intent'
export {
  DEFAULT_ENTRY_MARKER,
  DEFAULT_ENTRY_QUERY,
  defaultEntryDestination,
  resolveDefaultAuthenticatedDestination,
} from './default-entry'

// `intended_url` exists to resume the *specific thing* a visitor was trying to
// reach — a form, a payment, a signature, a backoffice record — not to restore
// whichever dashboard tab they last bounced off.
//
// The cookie is a plain cookie with no expiry, so a destination saved for one
// session outlives it. One logged-out glance at a sidebar link used to become
// the landing page of the next sign-in: people signing in with Google were
// dropped on /contacts, and a lapsed session on /templates/my-templates came
// back to the template shelf instead of their forms.
//
// So this is an allowlist rather than a denylist. A route that carries no state
// /home cannot show is not worth overriding the destination for, and the
// failure mode of forgetting to add a new prefix here — landing on /home — is
// the one users can recover from without noticing. A denylist has the opposite
// failure mode: every dashboard tab added later is a new way to strand someone.
const RESUMABLE_INTENT_PREFIXES = [
  '/admin', // backoffice deep links, set deliberately by lib/backoffice/access.js
  '/cashcow/connect', // linking a CashCow store, from the popup its settings page opens
  '/discount-request', // the nonprofit / student discount request, from pricing and its emails
  '/forms/', // one specific form: editor, share, stats, submissions, create
  '/home', // the default destination, so returning to it is always valid
  '/plan-trial', // the trial offer, opened from a signing-quota email
  '/redirect/', // checkout and billing-portal handoffs
  '/signing/', // a signature request addressed to this person
  '/subscriptions/', // where a payment provider returns them
  '/templates', // a public template someone was reading before signing in
]

// The one allowlisted prefix with a child that must not be resumed. The
// personal shelf is reachable only from the dashboard sidebar, so `intended_url`
// points at it exactly when a session lapsed there or a cookie outlived an
// earlier visit — and ending a sign-in on the shelf instead of the dashboard
// reads as the app having lost the plot. Matched as an exact path so the public
// template `/templates/my-templates-example` is unaffected.
const NON_RESUMABLE_PATHS = ['/templates/my-templates']

/**
 * Whether a URL is somewhere a just-authenticated user may be dropped.
 *
 * Shared with `middleware/auth.js` so the guard that *writes* `intended_url`
 * and the resolver that *reads* it cannot disagree about what counts as a
 * destination — and so a destination that would never be honoured is never
 * stored in the first place. Anything unsafe or unusable as an internal path
 * is rejected too, so callers can treat this as the single gate.
 *
 * Auth entry paths (`/login`, `/register`, `/setup`, `/password/…`) need no
 * special case: they are not resumable work, so the allowlist already refuses
 * them.
 */
export function isPostAuthLandingUrl(url) {
  const normalized = normalizeIntendedUrl(url)
  if (!normalized) return false

  const path = normalized.split(/[?#]/)[0].replace(/\/+$/, '') || '/'

  if (path.startsWith('/settings/mcp/')) return isMcpAuthDestination(normalized)
  if (NON_RESUMABLE_PATHS.includes(path)) return false

  return RESUMABLE_INTENT_PREFIXES.some((prefix) => (
    prefix.endsWith('/')
      ? path.startsWith(prefix)
      : path === prefix || path.startsWith(`${prefix}/`)
  ))
}

/**
 * The one destination a brand-new account is taken back to: the discount
 * request it signed up to send. Exact path only, so nothing else rides on it.
 */
/** The CashCow connect popup, which a brand-new account must return to as well. */
export function isCashCowConnectDestination(url) {
  const normalized = normalizeIntendedUrl(url)
  if (!normalized) return false

  return (normalized.split(/[?#]/)[0].replace(/\/+$/, '') || '/') === '/cashcow/connect'
}

export function isDiscountRequestDestination(url) {
  const normalized = normalizeIntendedUrl(url)
  if (!normalized) return false

  return (normalized.split(/[?#]/)[0].replace(/\/+$/, '') || '/') === '/discount-request'
}

/**
 * The one create-screen URL a brand-new account is taken back to: the claim of
 * the form the no-signup converter built for it before it existed. Exact path
 * and query, so nothing else rides on it.
 */
export function isGuestAiClaimDestination(url) {
  return normalizeIntendedUrl(url) === GUEST_AI_CLAIM_PATH
}

export function resolvePostAuthDestination({
  isQuick = false,
  isSetup = false,
  isInvited = false,
  isNewUser = false,
  intendedUrl = null,
  template = null,
  templateRef = null,
  checkoutPlan = null,
  checkoutYearly = null,
} = {}) {
  if (isQuick || isSetup) {
    return null
  }

  // Someone who accepted an invitation joined a workspace that already exists,
  // and the first thing they should see is that workspace. Deliberately not the
  // default-entry marker: an invitee to an empty workspace has no forms of their
  // own, and resolving that marker would open a creation wizard in front of
  // someone whose reason for being here was to look at somebody else's work.
  if (isInvited) {
    return { name: 'home' }
  }

  const templateSlug = normalizeTemplateSlug(template)
  const ref = normalizeTemplateRef(templateRef)
  const templateQuery = { template: templateSlug, ...(ref ? { ref } : {}) }

  if (isMcpAuthDestination(intendedUrl)) return intendedUrl

  if (isNewUser) {
    // A store owner who signed up from CashCow came to connect the store; the
    // popup they started in is waiting for exactly that.
    if (isCashCowConnectDestination(intendedUrl)) return normalizeIntendedUrl(intendedUrl)

    // A nonprofit or student who signed up from the pricing page to ask for
    // the discount came for the request, not for the form builder.
    if (isDiscountRequestDestination(intendedUrl)) return normalizeIntendedUrl(intendedUrl)

    // A visitor who converted a form without an account signed up to keep it.
    if (isGuestAiClaimDestination(intendedUrl)) return normalizeIntendedUrl(intendedUrl)

    // A visitor who picked a paid plan before registering must land in
    // checkout with the *interval they chose*, not in form creation —
    // dropping it here is how yearly intent used to become a monthly purchase.
    const checkoutFamily = normalizeCheckoutPlan(checkoutPlan)
    if (checkoutFamily) {
      return {
        name: 'redirect-checkout',
        query: {
          plan: checkoutFamily,
          yearly: String(checkoutYearly) === 'true' ? 'true' : 'false',
          source_surface: 'pricing_page',
          gate: 'pricing_page_cta',
        },
      }
    }

    // Straight to creation, with no `entry=default` detour: an account created
    // one second ago provably has no forms, and routing it through the
    // dashboard would flash an empty dashboard on the way to the same place.
    if (templateSlug) {
      return {
        name: 'forms-create',
        query: templateQuery,
      }
    }

    return { name: 'forms-create' }
  }

  if (isPostAuthLandingUrl(intendedUrl)) return normalizeIntendedUrl(intendedUrl)
  return templateSlug ? { name: 'forms-create', query: templateQuery } : defaultEntryDestination()
}