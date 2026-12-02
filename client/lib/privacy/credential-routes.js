/*
 * Browser routes and client-visible API paths that carry bearer credentials in
 * their first path segment after the prefix. Keep this list shared so audit,
 * telemetry, Sentry, and third-party loaders make the same privacy decision.
 */
export const CREDENTIAL_PATH_PREFIXES = [
  // client/pages/password/reset/[token].vue
  '/password/reset/',
  // client/pages/pro-offer/[token].vue
  '/pro-offer/',
  // client/pages/pro-offer/[token].vue -> /api/pro-offers/{token}
  '/pro-offers/',
  // client/pages/email/verify/[user].vue (Laravel signed verification URL)
  '/email/verify/',
  // client/pages/signing/[token].vue
  '/signing/',
  // client/pages/annual-report/[token].vue
  '/annual-report/',
  // client/pages/annual-report/[token].vue -> /api/annual-report-signing/{token}
  '/annual-report-signing/',
  // client/pages/evidence/copies/[token].vue
  '/evidence/copies/',
  // client/api/contacts.js -> /api/bulk-invites/{token}
  '/bulk-invites/',
  // client/pages/r/[token].vue (personal fill link)
  '/r/',
  // client/pages/r/[token].vue -> /api/fill/{token}/open
  '/fill/',
  // client/pages/cashcow/connect.vue -> /api/cashcow/link-requests/{state}
  '/cashcow/link-requests/',
  // client/pages/k/[token].vue (a new hire's employee-onboarding link)
  '/k/',
  // client/pages/k/[token].vue -> /api/employee-portal/{token}
  '/employee-portal/',
]

/*
 * Pages whose credential rides in the query instead: CashCow opens the settings
 * page with `?signed_request=`, and the connect popup carries the link `state`.
 * Both are whole documents that third-party scripts must never share.
 */
export const CREDENTIAL_QUERY_PAGE_PREFIXES = [
  // client/pages/cashcow/app.vue, client/pages/cashcow/connect.vue
  '/cashcow/',
  // client/pages/fireberry/connect.vue (the link state rides in the fragment)
  '/fireberry/',
  // client/pages/auth/handoff.vue (a one-time sign-in from Fireberry, in the fragment)
  '/auth/handoff',
]

export function isCredentialPath(path) {
  const raw = String(path || '')
  if (!raw) return false

  let pathname = raw
  let search = ''
  try {
    const url = new URL(raw, 'https://formy.local')
    pathname = url.pathname
    search = url.search
  } catch {
    pathname = raw.split(/[?#]/, 1)[0]
    search = raw.includes('?') ? `?${raw.split('?')[1].split('#')[0]}` : ''
  }

  // A signed link carries its credential in the query instead: the email
  // unsubscribe, resubscribe and preferences links hold the reader's address
  // and a signature that acts for them, and the ad pixels copy the page URL.
  if (/(?:^\?|&)signature=/i.test(search)) return true

  // vue-router matches routes case-insensitively, so `/Signing/<token>` renders
  // the same page and must get the same privacy decision.
  const lowered = pathname.toLowerCase()
  return CREDENTIAL_PATH_PREFIXES.some((prefix) => lowered.startsWith(prefix))
    || CREDENTIAL_QUERY_PAGE_PREFIXES.some((prefix) => lowered.startsWith(prefix))
}
