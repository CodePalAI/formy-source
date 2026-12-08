import { apiService } from './base'
import { OAUTH_FLOW_REQUEST } from './oauth'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'


export const authApi = rejectingThrows({
  // User operations
  user: {
    get: (options) => apiService.get('/user', options),
    delete: () => apiService.delete('/user'),

    updateProfile: (data) => apiService.patch('/settings/profile', data),

    // Guided dashboard tour — persists "seen it" on the user so the tour only
    // auto-starts on the genuine first visit, on any device.
    completeTour: (tour) => apiService.post(`/user/tours/${pathSegment(tour)}/complete`),

    // "How did you hear about us", asked once on the dashboard. Write-once server
    // side; feeds the backoffice `signup_source` column.
    recordSignupSource: (source, note = null) =>
      apiService.post('/user/signup-source', { source, note }),

    // Saves the account's mobile number (the post-sign-up phone step, and later
    // settings). `whatsappNotice` names the notice shown beside the field
    // (`welcome_v1` | `contact_v1`); the server records WhatsApp consent only
    // for the welcome one. Answers with the same JSON as GET /user.
    savePhone: (phone, whatsappNotice) =>
      apiService.post('/user/phone', { phone, whatsapp_notice: whatsappNotice }),

    // Claims the once-per-account greeting shown at the top of the create-form
    // wizard. Resolves to `{ welcomed, user }`; `welcomed` is true only for the
    // request that actually claimed it, so two open tabs cannot both celebrate.
    acknowledgeCreationWelcome: () => apiService.post('/user/creation-welcome'),

    // "הכול מוכר לי" on the review notice an OAuth account claim leaves.
    // Answers with the same JSON as GET /user.
    acknowledgeClaimReview: () => apiService.post('/user/claim-review'),

    // "Somebody is at the keyboard." Sends nothing and expects nothing back —
    // the server records its own clock. Read by the onboarding reminders so
    // they never land while the person is mid-sentence in the editor.
    // See `plugins/presence.client.js`.
    ping: () => apiService.post('/user/presence'),

    // The page heartbeat: `{ path, route, tab }`, where `path` is the route
    // pattern (`/forms/[slug]/edit`). Feeds the admin console's current page.
    // See `plugins/page-activity.client.js`.
    pageActivity: (payload) => apiService.post('/user/page-activity', payload)
  },

  // The signature-form trial, which the account owner opts into. Each call
  // resolves to `{ ..., user }` with the refreshed account.
  planTrial: {
    start: (data) => apiService.post('/plan-trial/start', data),
    dismissOffer: (surface) => apiService.post('/plan-trial/offer/dismiss', { surface }),
    dismissEnded: () => apiService.post('/plan-trial/ended-notice/dismiss'),
  },

  // Authentication
  login: (data) => apiService.post('/login', data),
  register: (data) => apiService.post('/register', data),
  logout: () => apiService.post('/logout'),
  // Sliding session renewal — see `plugins/auth-token-refresh.client.js`.
  refresh: () => apiService.post('/auth/refresh'),

  // Email verification (soft gate — users can build forms but must verify
  // before publishing). `verify` is hit from the signed link in the
  // verification email; `resend` re-issues that email.
  emailVerification: {
    open: (userId, query) => apiService.get(`/email/verify/${pathSegment(userId)}`, { query }),
    verify: (userId, query) => apiService.post(`/email/verify/${pathSegment(userId)}`, {}, { query }),
    resend: (email, source = 'unknown') => apiService.post('/email/resend', { email, source }),
    // Verify-by-code, used by the publish gate so an author never has to leave
    // the page. Neither call takes an address: the server reads it off the
    // session, so they cannot be aimed at another inbox.
    // `keepLive`: keep a code already mailed (the welcome email's) instead of
    // replacing it. Used when a verification step opens, never for "send again".
    requestCode: ({ keepLive = false } = {}) => apiService.post('/email/verification-code', keepLive ? { keep_live: true } : {}),
    confirmCode: (code) => apiService.post('/email/verification-code/confirm', { code }),
  },

  // OAuth
  oauth: {
    callback: (provider, data) => apiService.post(`/oauth/${pathSegment(provider)}/callback`, data, OAUTH_FLOW_REQUEST)
  },

  // Two-factor authentication
  twoFactor: {
    enable: () => apiService.post('/settings/two-factor/enable'),
    confirm: (data) => apiService.post('/settings/two-factor/confirm', data),
    disable: (data) => apiService.post('/settings/two-factor/disable', data),
    recoveryCodes: (data) => apiService.post('/settings/two-factor/recovery-codes', data),
    regenerateRecoveryCodes: (data) => apiService.post('/settings/two-factor/recovery-codes/regenerate', data),
    verify: (data) => apiService.post('/auth/two-factor/verify', data),
  }
})