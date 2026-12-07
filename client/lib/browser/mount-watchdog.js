import { captureException, flush, withScope } from '@sentry/core'
import { NamedDiagnosticError } from '~/lib/sentry/namedIssue.js'

/**
 * Notices a server-rendered page whose app never comes alive.
 *
 * A module request that fails is an error, and the chunk recovery in
 * plugins/0.error-handler.client.js reloads for it. A module request that never
 * *finishes* is not: the browser just keeps waiting, the app never mounts, and
 * nothing is thrown, logged or reported. The visitor is left with a form drawn
 * by the server that does not respond (FORMY-PHP-35: a respondent on one
 * government network sat on such a page for minutes, and nothing reached us).
 *
 * So, from the moment the app starts, this counts the time the page is actually
 * looked at. If hydration has not finished after 30 s of that, it hands over to
 * `onStall`, which reports it and spends the same reload budget a broken chunk
 * would.
 *
 * - Only visible time counts. A tab opened in the background and read later is
 *   not stalled, and a laptop that slept is not 30 s of waiting.
 * - A page still receiving its code is slow, not stuck: while a `/_nuxt/` file
 *   finished in the last 10 s it waits, up to 60 s in all.
 * - Hydration finishing (`app:suspense:resolve`) stops it for good. That hook
 *   also fires when the app gives up and shows its error page, which is a page
 *   the visitor can act on rather than a stall.
 */
export const MOUNT_DEADLINE_MS = 30_000
export const PROGRESS_GRACE_MS = 10_000
export const MOUNT_HARD_CAP_MS = 60_000
const TICK_MS = 1_000
const REPORT_FLUSH_MS = 2_000

function defaultNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function defaultVisible() {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

function defaultResources() {
  try {
    return performance.getEntriesByType('resource')
  } catch {
    return []
  }
}

/**
 * How far the page got with its own code: the number of `/_nuxt/` files that
 * arrived, and when the last of them did. A request that is still open has no
 * entry yet, which is exactly the one we are waiting for.
 */
export function ownCodeProgress(entries = defaultResources()) {
  let count = 0
  let lastEnd = -Infinity
  let protocol = ''
  for (const entry of entries || []) {
    if (!String(entry?.name || '').includes('/_nuxt/')) continue
    count += 1
    const end = Number(entry.responseEnd) || 0
    if (end >= lastEnd) {
      lastEnd = end
      protocol = entry.nextHopProtocol || protocol
    }
  }
  return { count, lastEnd, protocol }
}

function connectionDetails() {
  const connection = typeof navigator !== 'undefined' ? navigator.connection : null
  if (!connection) return {}
  return {
    effective_type: connection.effectiveType ?? null,
    rtt: connection.rtt ?? null,
    downlink: connection.downlink ?? null,
    save_data: connection.saveData ?? null,
  }
}

/**
 * @param {object} options
 * @param {(evidence: object) => void} options.onStall called once, when the page is judged stuck
 * @param {() => number} [options.now] milliseconds since navigation
 * @param {() => boolean} [options.visible]
 * @param {() => Array} [options.resources] resource timing entries
 * @returns {{ stop: () => void }}
 */
export function startMountWatchdog({
  onStall,
  now = defaultNow,
  visible = defaultVisible,
  resources = defaultResources,
} = {}) {
  let visibleMs = 0
  let last = now()
  let timer = null

  function stop() {
    if (timer === null) return
    clearInterval(timer)
    timer = null
  }

  function tick() {
    const current = now()
    // A throttled or suspended tab can come back after minutes; one tick
    // never counts for more than two.
    if (visible()) visibleMs += Math.min(Math.max(current - last, 0), 2 * TICK_MS)
    last = current
    if (visibleMs < MOUNT_DEADLINE_MS) return

    const progress = ownCodeProgress(resources())
    const sinceLastChunk = current - progress.lastEnd
    if (visibleMs < MOUNT_HARD_CAP_MS && sinceLastChunk < PROGRESS_GRACE_MS) return

    stop()
    onStall?.({
      visible_ms: Math.round(visibleMs),
      since_navigation_ms: Math.round(current),
      chunks_loaded: progress.count,
      last_chunk_ago_ms: progress.count ? Math.round(sinceLastChunk) : null,
      protocol: progress.protocol || null,
      ...connectionDetails(),
    })
  }

  timer = setInterval(tick, TICK_MS)
  return { stop }
}

/**
 * Reports a page that has not mounted, then waits briefly for the report to
 * leave, so a reload right after it does not cancel it. Never rejects.
 *
 * `reloading` is a warning: the recovery is about to try again. `gave_up` is
 * the visitor left with a page that does not work, and an error.
 */
export function reportPageNotMounted(outcome, evidence = {}) {
  try {
    withScope((scope) => {
      scope.setLevel(outcome === 'gave_up' ? 'error' : 'warning')
      scope.setTag('mount_watchdog', outcome)
      scope.setFingerprint(['page-not-mounted', outcome])
      scope.setContext('mount_watchdog', evidence)
      const seconds = Math.round((Number(evidence.visible_ms) || MOUNT_DEADLINE_MS) / 1000)
      captureException(new NamedDiagnosticError(
        'PageNotMounted',
        `The page had not started after ${seconds}s on screen (${outcome})`,
      ))
    })
  } catch {
    // Reporting must never stand between the visitor and the recovery.
  }
  return Promise.race([
    Promise.resolve().then(() => flush(REPORT_FLUSH_MS)).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), REPORT_FLUSH_MS)),
  ])
}
