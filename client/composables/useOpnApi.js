import { getDomain, getHost, customDomainUsed } from "~/lib/utils.js"
import { getCurrentFormPasswordCookieOptions } from '~/lib/forms/password-cookie.js'
import {
  MARKETING_CONSENT_HEADER,
  marketingConsentHeader,
  readCookieConsent,
} from '~/lib/privacy/cookie-consent.js'
import { VISITOR_HEADER, readVisitorId } from '~/lib/audit/visitor.js'
import {
  gatewayRetryDelay,
  isApplicationGatewayRefusal,
  isUnreportedGatewayFailure,
  reportGatewayFailure,
  willRetryFetch,
} from '~/lib/sentry/apiFailure.js'
import { API_RETRY_STATUS_CODES } from '~/lib/api-retry.js'
import { isStudioRequest, noteStudioResponse } from '~/lib/studio/power.js'
import { authorizationSent, resendableBody, resendableWithoutToken, unauthorizedOutcome } from '~/lib/auth/browser-changed.js'

// What each request left with (for its 401, and for opnFetch's one retry without the token), by its options
const sentWith = new WeakMap()

// While this tab refuses the session's token for its browser view (composables/useRefusedToken.js), its
// requests go out without it. Returns what the request left with, for its 401 (lib/auth/browser-changed.js).
function addAuthHeader(request, options) {
  const { token } = useCurrentActor()
  const { isRefused } = useRefusedToken()
  const callerAuthorization = authorizationSent(options.headers)
  const sent = {
    sentFor: token.value ?? null,
    withheld: Boolean(token.value) && isRefused.value && !callerAuthorization,
    callerAuthorization,
    outcome: null,
  }
  if (token.value && !isRefused.value) {
    options.headers = {
      Authorization: `Bearer ${token.value}`,
      ...options.headers,
    }
  }
  return sent
}

function addPasswordToFormRequest(request, options) {
  if (!request || !request.startsWith("/forms/")) return

  const slug = request.split("/")[2]

  const passwordCookie = useCookie("password-" + slug, getCurrentFormPasswordCookieOptions())
  if (slug !== undefined && slug !== "" && passwordCookie.value !== undefined) {
    options.headers["form-password"] = passwordCookie.value
  }
}

/**
 * Add custom domain header if custom domain is used
 */
function addCustomDomainHeader(request, options) {
  if (!customDomainUsed()) return
  options.headers["x-custom-domain"] = getDomain(getHost())
}

/**
 * Tell the API which browser this is, so the rows it writes on its own (a form
 * created, an integration added) land on the same session as the page views the
 * beacon reports. Without it the audit log has two disconnected halves and
 * cannot answer "what did they do just before that". Read-only and never
 * created here — minting an id from a background request would attach one to
 * visitors who never loaded a page.
 */
function addVisitorHeader(options) {
  if (import.meta.server) return

  const visitor = readVisitorId()
  if (visitor) options.headers[VISITOR_HEADER] = visitor
}

function addMarketingConsentHeader(options) {
  const consent = import.meta.client ? readCookieConsent(document.cookie) : null
  options.headers[MARKETING_CONSENT_HEADER] = marketingConsentHeader(consent)
}

export function getOpnRequestsOptions(request, opts) {
  const config = useRuntimeConfig()

  opts.headers = { accept: "application/json", ...opts.headers }

  // Authenticate requests coming from the server
  if (import.meta.server && config.apiSecret) {
    opts.headers["x-api-secret"] = config.apiSecret
  }

  const sent = addAuthHeader(request, opts)
  addPasswordToFormRequest(request, opts)
  addCustomDomainHeader(request, opts)
  addMarketingConsentHeader(opts)
  addVisitorHeader(opts)

  if (!opts.baseURL) {
    // Use privateApiBase only on server side, fallback to public.apiBase on client
    opts.baseURL = (import.meta.server && config.privateApiBase) || config.public.apiBase
  }

  // The hook below sees the full URL; the studio's own calls are told by their path.
  const studioRequest = isStudioRequest(request)

  const requestOptions = {
    retryStatusCodes: API_RETRY_STATUS_CODES,
    // A gateway failure is asked again after a moment, not at once into the same gap.
    retryDelay: gatewayRetryDelay,
    async onResponseError({ request, response, options }) {
      const { status } = response
      // Document Studio waking (503 studio_starting) or switched off (403
      // studio_paused), whichever page's call met it: the studio's shell says
      // so once (lib/studio/power.js). The caller still gets its rejection.
      if (studioRequest) noteStudioResponse(status, response._data)
      if (status === 401) {
        // Do not run token-expiry UX during SSR. Server-side bootstrap requests can
        // fail for context-specific reasons and should be retried client-side first.
        if (import.meta.client) {
          const { handleTokenExpiry, handleBrowserChanged } = useAuthFlow()
          const { token } = useCurrentActor()
          const { isRefused } = useRefusedToken()
          // A changed browser view is refused in this tab only, the session kept; a 401 for another token,
          // or for a request that left without it, says nothing of the session now (lib/auth/browser-changed.js)
          const outcome = unauthorizedOutcome({ body: response._data, ...sent, current: token.value ?? null, refused: isRefused.value })
          sent.outcome = outcome
          if (outcome === 'refuse') await handleBrowserChanged(sent.sentFor)
          else if (outcome === 'browser_changed') await handleBrowserChanged()
          else if (outcome === 'expired') await handleTokenExpiry()
        }
      } else if (status === 420) {
        // If invalid domain, redirect to main domain
        console.warn("Invalid response from back-end - redirecting to main domain")
        window.location.href =
          config.public.appUrl + "?utm_source=failed_custom_domain_redirect"
      } else if (isUnreportedGatewayFailure(status) && !isApplicationGatewayRefusal(response._data)) {
        // 502/503/504 mean the request never reached the application, so the
        // backend cannot report it and this is the only place it can be seen.
        // Reported once ofetch has no retry left for it: this hook runs on
        // every attempt. Not awaited: an observability call must not delay
        // the rejection the caller is waiting on. See lib/sentry/apiFailure.js.
        if (!willRetryFetch(status, options)) {
          void reportGatewayFailure({
            status,
            request,
            method: options?.method,
          })
        }
        console.error("Request error", status)
      } else if (status >= 500) {
        // A 500 means Laravel ran and its exception handler already filed this
        // in Sentry, with a stack trace this side could never produce.
        console.error("Request error", status)
      }
    },
    ...opts,
  }
  sentWith.set(requestOptions, sent)
  return requestOptions
}

// Set on the one retry without the token, so it is never sent a third time
const RETRIED_WITHOUT_TOKEN = Symbol('formy:retried-without-token')

/**
 * Whether a request the API refused for this tab's browser view is sent once
 * more without the token (lib/auth/browser-changed.js): a public respondent's
 * request, refused for the tab's own token (not one the caller sent itself),
 * the tab now refusing it (never in local-actor mode, where the token would go
 * again), its body sendable twice, not a retry already, and not one whose
 * caller handles its own errors.
 */
function retriesWithoutToken(request, callerOptions, options) {
  if (callerOptions[RETRIED_WITHOUT_TOKEN] || typeof callerOptions.onResponseError === 'function') return false
  const sent = sentWith.get(options)
  if (sent?.outcome !== 'refuse' || sent.callerAuthorization) return false
  if (!useRefusedToken().isRefused.value) return false
  return resendableWithoutToken(request, callerOptions.method) && resendableBody(callerOptions.body)
}

export const opnFetch = (request, opts = {}) => {
  // The caller's own options, before the request's are built over them: a retry starts from them again
  const callerOptions = { ...opts }
  const options = getOpnRequestsOptions(request, opts)
  const fetched = $fetch(request, options)
  if (!import.meta.client) return fetched
  return fetched.catch((error) => {
    if (!retriesWithoutToken(request, callerOptions, options)) throw error
    return opnFetch(request, { ...callerOptions, [RETRIED_WITHOUT_TOKEN]: true })
  })
}

export const useOpnApi = (request, opts = {}) => {
  return useFetch(request, getOpnRequestsOptions(request, opts))
}
