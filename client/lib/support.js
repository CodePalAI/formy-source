export const SUPPORT_TOPICS = ['support', 'billing', 'sales', 'feedback', 'other']
export const SUPPORT_RETRY_WINDOW_MS = 900_000

export function isSupportExcludedRoute(route) {
  const name = typeof route?.name === 'string' ? route.name.split('___')[0] : ''
  const path = String(route?.path || '').replace(/\/+$/, '')
  return name === 'forms-slug'
    || name === 'signing-token'
    || path.startsWith('/signing/')
    || name === 'k-token'
    || path.startsWith('/k/')
    || (/^\/forms\/[^/]+$/.test(path) && path !== '/forms/create')
}

// The form editor already offers contact from its own help menu, so the
// floating launcher would only duplicate it while covering the editor canvas.
// The checkout page offers a WhatsApp chat and a support button of its own,
// and there the launcher sat on the payment form's last fields on phones.
// The sign-in pages (everything on AuthEntryScaffold) carry a help link in
// their own footer, and the floating button sat on their action column (the
// password rules, the legal links).
// Support itself stays available everywhere; only the button is hidden.
const AUTH_ENTRY_ROUTE_NAMES = new Set([
  'login', 'register', 'password-email', 'password-reset-token', 'oauth-provider-callback', 'auth-slug-callback',
  'onboarding-phone',
])

export function isSupportLauncherHiddenRoute(route) {
  const name = typeof route?.name === 'string' ? route.name.split('___')[0] : ''
  const path = String(route?.path || '').replace(/\/+$/, '')
  return name === 'forms-slug-edit' || /^\/forms\/[^/]+\/edit$/.test(path)
    || name === 'redirect-checkout' || path === '/redirect/checkout'
    || AUTH_ENTRY_ROUTE_NAMES.has(name)
    || /^\/(login|register|password\/email|password\/reset\/[^/]+|oauth\/[^/]+\/callback|auth\/[^/]+\/callback|onboarding\/phone)$/.test(path)
    // The document studio keeps its side column in that corner; the sidebar
    // still offers support there.
    || name === 'studio' || name.startsWith('studio-') || /^\/studio(\/|$)/.test(path)
    // So does the proposal checker: its light table and queue rows reach that
    // corner, and a lifted page fills it.
    || name === 'review' || name.startsWith('review-') || /^\/review(\/|$)/.test(path)
}

export function supportMailto(mailbox, subject, message = '') {
  const query = [`subject=${encodeURIComponent(subject)}`]
  if (message) query.push(`body=${encodeURIComponent(message)}`)
  return `${mailbox}?${query.join('&')}`
}

export function initialSupportState() {
  return {
    open: false,
    draft: { email: '', name: '', topic: 'support', message: '', page: '', includeContext: true, website: '' },
    pending: null,
    busy: false,
    errors: {},
    error: '',
    receipt: null,
    sentEmail: '',
  }
}
