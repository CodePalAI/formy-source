/**
 * Formy's planned maintenance, as the browser meets it.
 *
 * While a full writer drain empties the API (scripts/native-entitlement-seal.sh
 * drain; a re-seal no longer drains, it freezes only billing and entitlement
 * writes, see lib/billing-updating.js), the load balancer answers
 * formy.co.il/api/* itself, before any task is gone, with
 *
 *   503 {"code":"maintenance","retry_after":30,"message":"..."}
 *
 * A load balancer's fixed response cannot set headers, so the wait it asks for
 * is `retry_after` in the body rather than a Retry-After header. It is no
 * outage (lib/sentry/apiFailure.js does not report it): whoever meets it is
 * told calmly that Formy is being updated, and what they were doing waits.
 *
 * Only the browser ever sees it. The server render reaches the API inside the
 * VPC, past the load balancer, so a drain reaches it as a failed connection.
 */

export const MAINTENANCE_CODE = 'maintenance'

/** What `retry_after` is taken to be when the body names none. */
export const MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS = 30

/** The automatic retries never come sooner than this... */
export const MAINTENANCE_RETRY_MIN_SECONDS = 30

/** ...nor later: a drain lasts about ten minutes, and the page should follow it closely. */
export const MAINTENANCE_RETRY_MAX_SECONDS = 60

const MAINTENANCE_RETRY_BACKOFF = 1.5

function statusOf(error) {
  for (const candidate of [error?.statusCode, error?.status, error?.response?.status]) {
    const status = Number(candidate)
    if (Number.isInteger(status) && status > 0) return status
  }
  return null
}

function bodyOf(error) {
  const body = error?.data ?? error?.response?._data
  if (typeof body !== 'string') return body
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

/**
 * The planned maintenance behind a failed request, or null when it is anything
 * else. Reads ofetch's FetchError (`statusCode`, `data`), its `response`
 * (`status`, `_data`), and an error that wraps one as its `cause` (Nuxt's
 * useFetch, a caller's own).
 *
 * @param {unknown} error
 * @returns {{ retryAfter: number } | null} `retryAfter` in seconds
 */
export function plannedMaintenance(error) {
  if (!error || typeof error !== 'object') return null

  const body = statusOf(error) === 503 ? bodyOf(error) : null
  if (!body || typeof body !== 'object' || body.code !== MAINTENANCE_CODE) {
    return error.cause && error.cause !== error ? plannedMaintenance(error.cause) : null
  }

  const seconds = Number(body.retry_after)
  return {
    retryAfter: Number.isFinite(seconds) && seconds > 0
      ? Math.ceil(seconds)
      : MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
  }
}

/**
 * How long to wait before the next automatic attempt: what the maintenance
 * asked for, kept between 30 and 60 seconds, and half as long again after each
 * attempt that met it still going.
 *
 * @param {number} retryAfter seconds, from plannedMaintenance()
 * @param {number} [attempt] attempts already made, from 0
 * @returns {number} milliseconds
 */
export function maintenanceRetryDelay(retryAfter, attempt = 0) {
  const asked = Number.isFinite(retryAfter) ? retryAfter : MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS
  const first = Math.min(Math.max(asked, MAINTENANCE_RETRY_MIN_SECONDS), MAINTENANCE_RETRY_MAX_SECONDS)
  const backedOff = first * MAINTENANCE_RETRY_BACKOFF ** Math.max(0, attempt)
  return Math.round(Math.min(backedOff, MAINTENANCE_RETRY_MAX_SECONDS) * 1000)
}

/**
 * Asks again, quietly, until the maintenance is over.
 *
 * `start(maintenance)` waits `maintenanceRetryDelay()` and calls `retry()`,
 * which resolves to the error the attempt met (null once it got through). While
 * that is still planned maintenance it waits longer and asks again; anything
 * else ends it, and the page shows what it got. Nothing is asked while the
 * page is hidden: a timer that comes due then waits for the page to be shown,
 * and asks at once. Nor while `busy()` (a manual retry in flight). `stop()`
 * ends it all; call it when the page goes away. Starting it again while it
 * runs changes nothing.
 *
 * @param {{
 *   retry: () => Promise<unknown>,
 *   busy?: () => boolean,
 *   document?: { hidden?: boolean, addEventListener?: Function, removeEventListener?: Function } | null,
 *   setTimer?: (callback: () => void, ms: number) => unknown,
 *   clearTimer?: (id: unknown) => void,
 * }} options
 * @returns {{ start: (maintenance: { retryAfter: number } | null) => void, stop: () => void, readonly running: boolean }}
 */
export function createMaintenanceRetry({
  retry,
  busy = () => false,
  document: doc = globalThis.document ?? null,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let running = false
  let maintenance = null
  let attempt = 0
  let timer = null
  let inFlight = false
  let awaitingVisible = false

  const hidden = () => Boolean(doc?.hidden)

  const onVisibilityChange = () => {
    if (!running || !awaitingVisible || hidden()) return
    awaitingVisible = false
    ask()
  }

  function stop() {
    running = false
    maintenance = null
    awaitingVisible = false
    if (timer !== null) clearTimer(timer)
    timer = null
    doc?.removeEventListener?.('visibilitychange', onVisibilityChange)
  }

  function schedule() {
    if (!running || timer !== null || inFlight) return
    timer = setTimer(() => {
      timer = null
      ask()
    }, maintenanceRetryDelay(maintenance.retryAfter, attempt))
  }

  function ask() {
    if (!running || inFlight) return
    if (hidden()) {
      awaitingVisible = true
      return
    }
    if (busy()) {
      schedule()
      return
    }

    inFlight = true
    attempt += 1
    Promise.resolve()
      .then(() => retry())
      .then((error) => plannedMaintenance(error), () => null)
      .then((still) => {
        inFlight = false
        if (!running) return
        if (!still) {
          stop()
          return
        }
        maintenance = still
        schedule()
      })
  }

  function start(next) {
    if (running || !next) return
    running = true
    maintenance = next
    attempt = 0
    doc?.addEventListener?.('visibilitychange', onVisibilityChange)
    schedule()
  }

  return {
    start,
    stop,
    get running() {
      return running
    },
  }
}
