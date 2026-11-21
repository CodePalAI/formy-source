/**
 * Reporting for API failures the *server* cannot report.
 *
 * The backend reports its own 500s: Laravel catches the exception, and the
 * handler ships it to Sentry with a stack trace. Re-reporting those from the
 * browser would only add a second, stack-less issue for every one of them.
 *
 * There is a class of failure where that reasoning breaks down, because the
 * application never got to run — or was killed before it could speak:
 *
 *   502  the proxy could not get a valid response out of PHP-FPM
 *   503  no healthy targets behind the load balancer
 *   504  the request exceeded the gateway timeout, so the worker was killed
 *        mid-request and the exception handler never ran
 *
 * For all three, Sentry's server project stays completely silent. And the
 * browser was equally silent: `onResponseError` wrote `console.error` — which
 * the SDK records as a breadcrumb, never as an issue — and the caller turned
 * the rejection into a toast. A gateway-level outage produced no Sentry event
 * from either half of the stack.
 *
 * A 503 is almost never planned: this app does not use `artisan down`. The one
 * exception is the native-entitlement re-seal in deploy-prod.yml, which scales
 * the API to zero for a few minutes when a release changes plan, price or
 * feature-flag configuration. It first puts up a load balancer rule that
 * answers the API with 503 `{"code":"maintenance"}` (lib/api-maintenance.js),
 * which is not reported. A burst in this issue that lines up with the deploy's
 * "drain the writers for the re-seal" step is a request that slipped past that
 * rule (or one sent where it does not apply), not an outage.
 *
 * That window, a rolling deploy's brief gaps, and a tab that keeps polling
 * through either once made most of this issue's events (FORMY-PHP-48: 73
 * events in an hour, nearly all from one tab). So a failure is reported only
 * when nothing will ask again: not while ofetch still has a retry for it
 * (`willRetryFetch`, which useOpnApi checks), and the retry waits a moment
 * (`gatewayRetryDelay`) rather than repeating into the same gap. A tab
 * reports each status at most once in half an hour (`claimGatewayReport`), so
 * the count reads as the people who met the outage, not how often their tabs
 * polled or reloaded. Crawlers are never reported: their requests are not people's.
 */

/**
 * Statuses that mean the request died outside the application.
 */
import { NamedDiagnosticError } from './namedIssue.js'
import { MAINTENANCE_CODE } from '../api-maintenance.js'
import { BILLING_UPDATING_CODE } from '../billing-updating.js'

const UNREPORTED_GATEWAY_STATUSES = new Set([502, 503, 504])

/**
 * @param {unknown} status
 * @returns {boolean}
 */
export function isUnreportedGatewayFailure(status) {
  return UNREPORTED_GATEWAY_STATUSES.has(Number(status))
}

/**
 * Refusals the application sends on purpose with a gateway status. The request
 * reached Laravel and was answered: a payment paused by staff is a 503, and
 * Cardcom not answering Formy is a 502. Neither is the outage this report is
 * for, and the payer already sees a calm explanation. Nor is Document Studio's
 * engine waking from the power switch's sleep (a 503 `studio_starting`, asked
 * again in a moment while the studio says it is waking). Nor Formy's planned
 * maintenance during a full writer drain: the load balancer, not Laravel,
 * answers that 503 `maintenance`, and the visitor is told Formy is being
 * updated. Nor a re-seal's entitlement write freeze: Laravel refuses a billing
 * or entitlement write with 503 `billing_updating` before changing anything,
 * and whoever met it is told billing is being updated (lib/billing-updating.js).
 */
const APPLICATION_GATEWAY_CODES = new Set([
  'payment_paused',
  'payment_provider_unavailable',
  'studio_starting',
  MAINTENANCE_CODE,
  BILLING_UPDATING_CODE,
])

/**
 * @param {unknown} body the parsed response body
 * @returns {boolean}
 */
export function isApplicationGatewayRefusal(body) {
  const code = body && typeof body === 'object' ? body.code : null
  return typeof code === 'string' && APPLICATION_GATEWAY_CODES.has(code)
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Collapse a request path to its route shape, so `/forms/4221/answer` and
 * `/forms/9887/answer` are one endpoint rather than two.
 *
 * Used for the tag only — never the fingerprint. Form slugs are opaque and
 * cannot be told apart from real route segments, so this cannot be made exact;
 * grouping is done on the status alone precisely so an imperfect path here can
 * never fragment an outage into thousands of issues.
 *
 * @param {unknown} request the value passed to $fetch
 * @returns {string}
 */
export function normalizeApiPath(request) {
  if (typeof request !== 'string' || request === '') return 'unknown'

  let path = request

  // Drop an origin if a fully-qualified URL was passed.
  const schemeIndex = path.indexOf('://')
  if (schemeIndex !== -1) {
    const afterScheme = path.slice(schemeIndex + 3)
    const slashIndex = afterScheme.indexOf('/')
    path = slashIndex === -1 ? '/' : afterScheme.slice(slashIndex)
  }

  // Query strings and fragments carry ids, cursors and tokens.
  path = path.split(/[?#]/)[0]

  return path
    .split('/')
    .map((segment) => {
      if (segment === '') return segment
      if (/^\d+$/.test(segment)) return ':id'
      if (UUID_PATTERN.test(segment)) return ':uuid'
      return segment
    })
    .join('/')
}

/** ofetch's own list, for a request that names none (ofetch 1.5). */
const OFETCH_RETRY_STATUS_CODES = new Set([408, 409, 425, 429, 500, 502, 503, 504])

const PAYLOAD_METHODS = new Set(['PATCH', 'POST', 'PUT', 'DELETE'])

/**
 * Whether ofetch will send this request again after this failed attempt,
 * by its own rule: the retries left (`options.retry`, by default one for a
 * request without a body and none for one with), and the statuses it retries.
 * Its response hook runs on every attempt, before it decides.
 *
 * @param {number} status
 * @param {{ retry?: number|false, method?: string, retryStatusCodes?: number[] } | undefined} options
 * @returns {boolean}
 */
export function willRetryFetch(status, options) {
  if (!options || options.retry === false) return false
  const method = String(options.method ?? 'GET').toUpperCase()
  const retries = typeof options.retry === 'number' ? options.retry : (PAYLOAD_METHODS.has(method) ? 0 : 1)
  if (retries <= 0) return false
  const codes = options.retryStatusCodes
  return Array.isArray(codes) ? codes.includes(Number(status)) : OFETCH_RETRY_STATUS_CODES.has(Number(status))
}

/** How long a retry after a gateway failure waits: past a target's brief gap, not into it. */
export const GATEWAY_RETRY_DELAY_MS = 1000

/**
 * ofetch's `retryDelay`: a moment after a gateway failure, at once after any
 * other (ofetch's default).
 *
 * @param {{ response?: { status?: number } }} context
 * @returns {number}
 */
export function gatewayRetryDelay(context) {
  return isUnreportedGatewayFailure(context?.response?.status) ? GATEWAY_RETRY_DELAY_MS : 0
}

/**
 * Crawlers and audit tools. They fetch pages during a deploy like anyone, but
 * their failures are no person's, and one crawling through a re-seal filled
 * the issue with them.
 */
const BOT_USER_AGENT = /bot\b|crawl|spider|slurp|facebookexternalhit|bingpreview|headlesschrome|lighthouse|pagespeed/i

/**
 * @param {unknown} userAgent
 * @returns {boolean}
 */
export function isBotUserAgent(userAgent) {
  return typeof userAgent === 'string' && BOT_USER_AGENT.test(userAgent)
}

/**
 * How often one browser tab reports a status: its page session (a reload, or
 * a page the SPA leaves and loads again, is the same tab still), so a tab that
 * keeps polling or reloading through a deploy reports it once. A later outage
 * in a tab left open is still reported.
 */
const TAB_REPORT_INTERVAL_MS = 30 * 60 * 1000

/** On the server, one process serves everyone: each status is reported at most this often. */
const SERVER_REPORT_INTERVAL_MS = 5 * 60 * 1000

const TAB_STORAGE_PREFIX = 'formy:api-gateway-reported:'

/** status => when it was last reported, in this page or process */
const reportedAt = new Map()

function tabStorage(browser) {
  try {
    return browser ? globalThis.sessionStorage ?? null : null
  } catch {
    // Storage blocked (privacy settings, a sandboxed frame): this page alone remembers.
    return null
  }
}

/**
 * Whether this failure may be reported, recording that it is: in a browser
 * tab once per status every half hour (its page session, kept across
 * reloads), on the server once per status every five minutes.
 *
 * @param {number} status
 * @param {{ browser?: boolean, now?: number }} [at]
 * @returns {boolean}
 */
export function claimGatewayReport(status, { browser = typeof window !== 'undefined', now = Date.now() } = {}) {
  const key = String(status)
  const interval = browser ? TAB_REPORT_INTERVAL_MS : SERVER_REPORT_INTERVAL_MS
  const storage = tabStorage(browser)
  let last = reportedAt.get(key)
  try {
    const stored = Number(storage?.getItem(TAB_STORAGE_PREFIX + key))
    if (Number.isFinite(stored) && stored > 0 && (last === undefined || stored > last)) last = stored
  } catch {
    // Unreadable storage: what this page remembers still holds.
  }
  if (last !== undefined && now - last < interval) return false

  reportedAt.set(key, now)
  try {
    storage?.setItem(TAB_STORAGE_PREFIX + key, String(now))
  } catch {
    // Full or blocked storage: what this page remembers still holds.
  }
  return true
}

/** Forget what this page reported (tests). */
export function resetGatewayReports() {
  reportedAt.clear()
}

/**
 * Report a gateway failure to Sentry, if the SDK is running, at most once a
 * tab for each status (see `claimGatewayReport`), and never from a crawler.
 *
 * Fingerprinted on the status alone: an outage is one issue with a rising
 * event count — which is what makes it legible as an outage — rather than one
 * issue per affected endpoint. The endpoint stays available as a tag.
 *
 * Deliberately does not throw and does not await the caller's request: this
 * runs inside `onResponseError`, and an observability path must never be able
 * to change the behaviour of the request it is observing.
 *
 * @param {{ status: number, request: unknown, method?: string }} failure
 * @returns {Promise<void>}
 */
export async function reportGatewayFailure({ status, request, method }) {
  try {
    if (isBotUserAgent(globalThis.navigator?.userAgent)) return
    if (!claimGatewayReport(status)) return

    const path = normalizeApiPath(request)

    const Sentry = await import('@sentry/nuxt')

    // No DSN configured (local, CI, self-hosted) — nothing to report to.
    if (!Sentry.getClient?.()) return

    Sentry.withScope((scope) => {
      scope.setFingerprint(['api-gateway-failure', String(status)])
      scope.setLevel('error')
      scope.setTag('api.status', String(status))
      scope.setTag('api.path', path)
      scope.setContext('api_failure', {
        status,
        path,
        method: method ?? 'GET',
      })

      Sentry.captureException(
        new NamedDiagnosticError(
          'ApiGatewayUnreachable',
          `API unreachable: ${status} on ${path}`
        )
      )
    })
  } catch {
    // Reporting is best-effort. A failure here must stay invisible to the user,
    // and must not surface as an unhandled rejection from the caller's `void`.
  }
}
