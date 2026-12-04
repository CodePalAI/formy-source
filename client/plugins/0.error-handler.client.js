/**
 * Recovers from code that could not be loaded, without ever costing the page
 * its address or its server-rendered content.
 *
 * Nuxt reports every dynamic import that fails through `app:chunkError`: a
 * route component, but also each chunk a `NuxtLink` prefetches because it
 * scrolled into view, and each lazy plugin or component. Most of those are
 * optional. This plugin used to reload on any of them, at
 * `router.currentRoute`, and two things went wrong:
 *
 * - While the first navigation is still resolving, `currentRoute` is the
 *   router's start location, whose `fullPath` is "/". A chunk that failed then
 *   sent the visitor to the home page, and Googlebot recorded "Page with
 *   redirect" for URLs that answer 200.
 * - A failed prefetch on a page that was working fine still reloaded it, and
 *   once a reload had been spent the error page took over. That page is
 *   noindex, so Google dropped URLs whose server HTML was fine.
 *
 * So:
 *
 * - `app:chunkError` alone is only recorded, never acted on.
 * - A person is reloaded only when the code the current page needs is missing:
 *   `router.onError` for a navigation (at its target, like Nuxt's own
 *   `nuxt:chunk-reload`, which `emitRouteChunkError: 'manual'` turns off so
 *   there is exactly one reloader), or a chunk failure that is about to put up
 *   the error page (at the address the browser shows). Neither ever reads
 *   `router.currentRoute`.
 * - A crawler or automated browser is never reloaded and never shown the error
 *   page for a chunk failure. Its chunk errors are cleared, an error before the
 *   app mounts leaves the server-rendered page standing, and links do not
 *   prefetch on visibility.
 *
 * Reloads go through `reloadNuxtApp`, which owns the `nuxt:reload`
 * sessionStorage guard (one reload per path per 10s) and persists the payload.
 * Re-implementing them with `location.assign` would run outside that guard and
 * could loop. The one exception is the second reload of a cycle, which forces
 * past that guard because our own budget (`MAX_AUTOMATIC_RELOADS`) bounds it.
 *
 * A page can also fail without any error at all: the request for a module it
 * needs just never finishes, so the app neither mounts nor reports anything.
 * For people on a server-rendered page, `lib/browser/mount-watchdog.js` notices
 * a page that has not mounted after 30 s of being looked at, reports it, and
 * spends the same reload budget on it.
 */
import { watch } from 'vue'
import { clearError, injectHead, reloadNuxtApp, tryUseNuxtApp } from '#app'
import { markAppMounted } from '~/lib/browser/app-start-state.js'
import { isAutomatedClient } from '~/lib/browser/automated-client.js'
import { reportPageNotMounted, startMountWatchdog } from '~/lib/browser/mount-watchdog.js'
import { removeStalledPageNotice, showStalledPageNotice } from '~/lib/browser/stalled-page-notice.js'
import { keepTypedAnswers } from '~/lib/forms/typed-before-load.js'
import { mcpContinuationInProgress } from '~/lib/mcp/privacy.js'

// `error.message` wording for a failed dynamic import differs per engine, and
// Vite's preload helper adds its own. Match them all so recovery is not
// Chromium-only.
//
// Deliberately absent: "Unable to preload CSS". Vite's preload helper still
// resolves the module after a stylesheet preload fails, and Nuxt calls
// `event.preventDefault()` for exactly that message (nuxt/dist/app/nuxt.js) —
// it is a recoverable blip, not a broken chunk. Reloading on it would throw
// away unsaved form-builder state for an app that is working fine.
const CHUNK_ERROR_PATTERNS = [
  // Chromium
  'failed to fetch dynamically imported module',
  // Firefox
  'error loading dynamically imported module',
  // Safari / WebKit
  'importing a module script failed',
  'module source uri is not allowed',
  // Legacy webpack-style messages
  'loading chunk',
  'loading css chunk',
  // An HTML error page was served where a JS chunk was expected (stale CDN
  // path, SPA fallback misconfiguration).
  'is not a valid javascript mime type',
]

/**
 * Marks the reloads already spent trying to fix a broken chunk on this path.
 *
 * Reloading fixes the common case -- a deploy rotated the asset hashes while
 * the tab sat open -- and that case is noise, not a bug. A chunk that fails
 * *again* after the page was already reloaded is either a network that drops
 * requests (FORMY-PHP-35: one government network loses a module of ~90 on some
 * page loads, and a further reload usually gets through) or a chunk that
 * genuinely is not being served. So a page gets two automatic reloads, and
 * only a failure after both reaches us and puts up the error page.
 *
 * The window runs from the first reload of the cycle. It is long enough to
 * hold a full cycle of the mount watchdog (lib/browser/mount-watchdog.js),
 * which waits 30 s of visible time per page load before it acts, so a page
 * that stalls every time stops after its two reloads instead of starting over.
 */
const RECOVERY_KEY = 'formy:chunk-recovery'
const RECOVERY_WINDOW_MS = 5 * 60_000
export const MAX_AUTOMATIC_RELOADS = 2

/**
 * Identifies the document that is running this copy of the bundle.
 *
 * A page that cannot load its code rarely fails just one chunk: the route
 * component, its layout and the components it imports all fail in the same
 * tick. The first failure schedules the reload; the rest arrive before the
 * browser has navigated away, and without a way to tell "the reload has not
 * happened yet" from "the reload happened and did not help" they were all
 * recorded as proof that recovery had failed.
 *
 * Module scope is per document: a reload re-executes the bundle and mints a new
 * id. So an attempt carrying *this* id is one this document scheduled and is
 * still waiting on, and an attempt carrying a different id is one a previous
 * document already spent.
 */
const DOCUMENT_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export const CHUNK_RECOVERY_FAILED_FLAG = '__formyChunkRecoveryFailed'

/**
 * Whether this document has already reported a failed recovery.
 *
 * The burst that motivated `DOCUMENT_ID` does not stop once the reload has
 * landed: the reloaded page is served the same dead HTML, warms the same
 * in-viewport links, and fails the same handful of chunks — so a single page
 * load that cannot recover reported itself once per broken chunk. That turned
 * one Googlebot render into three or four events and made the issue count a
 * measure of how many links happened to be on screen rather than how many page
 * loads were actually broken.
 *
 * One document that fails to recover is one failure, so the flag is raised
 * once; `beforeSend` lowers it after the report it gates, and the rest of the
 * same burst are dropped as the same event.
 */
let exhaustedAlreadyReported = false

/** Errors Nuxt reported through `app:chunkError` (a failed dynamic import). */
let chunkErrors = new WeakSet()

/** The first error raised before the app mounted, while the server HTML is all the visitor has. */
let preMountError = null
let mountStarted = false
let headGuardInstalled = false

/** This document already handed the browser a reload; further failures are the same event. */
let reloadScheduled = false

/** Test seam: each test case stands in for a fresh document. */
export function resetExhaustedReportingForTests() {
  exhaustedAlreadyReported = false
  chunkErrors = new WeakSet()
  preMountError = null
  mountStarted = false
  headGuardInstalled = false
  reloadScheduled = false
}

function readRecoveryAttempt() {
  try {
    const raw = window.sessionStorage?.getItem(RECOVERY_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    // Private mode, or storage disabled. Treat as "no attempt recorded" so we
    // still reload once rather than refusing to recover at all.
    return null
  }
}

/** Records that this document is reloading `path`, as reload number `attempts` of the cycle. */
export function markRecoveryAttempt(path, { attempts = 1, at = Date.now() } = {}) {
  try {
    window.sessionStorage?.setItem(
      RECOVERY_KEY,
      JSON.stringify({ path, at, doc: DOCUMENT_ID, attempts }),
    )
  } catch {
    // Nothing to do; the worst case is one extra reload.
  }
}

/** How many reloads this cycle has spent: an attempt without the field was the first. */
function attemptsSpent(attempt) {
  const attempts = Number(attempt?.attempts ?? 1)
  return Number.isFinite(attempts) && attempts >= 1 ? attempts : 1
}

/**
 * Classifies where a path stands in the recovery cycle.
 *
 * - `fresh`     nothing spent yet; reload and see.
 * - `pending`   this document already scheduled a reload that has not landed.
 *               Another chunk from the same doomed page load is not new
 *               information, so it is neither reloaded again nor reported.
 * - `retry`     a *previous* document reloaded for this path and it failed
 *               again, with an automatic reload still left in the budget.
 * - `exhausted` every automatic reload was spent and a chunk still failed.
 *               Reloading has been proven not to work, so the error is real
 *               and has to reach us.
 *
 * An attempt with no `doc` predates that field, which means it was written by
 * an earlier build — necessarily an earlier document — so it counts as spent.
 */
export function recoveryStateFor(path) {
  const attempt = readRecoveryAttempt()
  if (!attempt || attempt.path !== path) return 'fresh'
  if (Date.now() - Number(attempt.at ?? 0) >= RECOVERY_WINDOW_MS) return 'fresh'
  if (attempt.doc === DOCUMENT_ID) return 'pending'
  if (!attempt.doc) return 'exhausted'
  return attemptsSpent(attempt) < MAX_AUTOMATIC_RELOADS ? 'retry' : 'exhausted'
}

export function reloadAlreadyFailedFor(path) {
  return recoveryStateFor(path) === 'exhausted'
}

export function isChunkLoadError(error) {
  const message = String(error?.message ?? error ?? '').toLowerCase()
  if (!message) return false
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}

function isChunkFailure(error) {
  if (!error) return false
  if (isChunkLoadError(error) || isChunkLoadError(error.cause)) return true
  return isTrackedChunkError(error) || isTrackedChunkError(error.cause)
}

function isTrackedChunkError(error) {
  return typeof error === 'object' && error !== null && chunkErrors.has(error)
}

function trackChunkError(error) {
  if (typeof error !== 'object' || error === null) return
  // Nuxt already cancels the reload for this one (nuxt/dist/app/nuxt.js): the
  // module still loads, only its stylesheet preload failed.
  if (String(error.message ?? '').toLowerCase().includes('unable to preload css')) return
  chunkErrors.add(error)
}

/** The address the browser shows, which is where the visitor actually is. */
function currentDocumentPath() {
  const { pathname = '/', search = '', hash = '' } = window.location ?? {}
  return `${pathname}${search}${hash}`
}

function isServerRenderedDocument(nuxtApp) {
  const serverRendered = nuxtApp?.payload?.serverRendered
  if (typeof serverRendered === 'boolean') return serverRendered
  try {
    return document.getElementById('__NUXT_DATA__')?.dataset?.ssr === 'true'
  } catch {
    return false
  }
}

function recoverAt(path) {
  // Leaving for the bound OAuth client cancels lazy prefetches. Do not let
  // their chunk errors replace a successful continuation with a local reload.
  if (mcpContinuationInProgress()) return false
  // The browser is already on its way to a fresh copy of the page.
  if (reloadScheduled) return false

  const key = String(path).split('#')[0]

  // A failure on a path whose automatic reloads are all spent means the chunk
  // is not coming back. Reloading again would spend the user's time on a fix
  // that has already been proven not to work, so stop, let the error through
  // to reporting, and let the app surface it.
  const state = recoveryStateFor(key)
  if (state === 'exhausted') {
    // Only the first broken chunk of this document is news; the rest of the
    // burst describe the same failed page load. Raise the flag once and leave
    // it up: `beforeSend` reports the first chunk error that reaches it and
    // lowers the flag itself. One failed navigation lands here several times
    // (router.onError, app:error, the error watcher) before Sentry's own
    // app:error handler runs, so lowering it here lost the one report.
    if (!exhaustedAlreadyReported) {
      window[CHUNK_RECOVERY_FAILED_FLAG] = true
      exhaustedAlreadyReported = true
    }
    // The error page is about to replace the form, and with it whatever the
    // respondent typed while the page loaded. Its retry brings it back.
    keepTypedAnswers()
    return false
  }

  // This document already scheduled a reload and the browser has not
  // navigated away yet.
  if (state === 'pending') return false

  const previous = state === 'retry' ? readRecoveryAttempt() : null
  markRecoveryAttempt(key, previous
    ? { attempts: attemptsSpent(previous) + 1, at: Number(previous.at) || Date.now() }
    : {})
  reloadScheduled = true
  // The reloaded page starts from the server's empty form; it takes back what
  // was typed into this one.
  keepTypedAnswers()
  const { pathname, search } = window.location
  // `reloadNuxtApp` reloads in place (keeping the query and the hash) only
  // when it is handed the bare pathname of the current page.
  reloadNuxtApp({
    path: key === `${pathname}${search}` ? pathname : path,
    persistState: true,
    // Nuxt's own guard allows one reload per path per 10 s, and a page that
    // fails again usually does so sooner than that, which would silently
    // cancel the second reload and leave the visitor with neither a page nor
    // the error page. The budget above already bounds this cycle.
    ...(previous ? { force: true } : {}),
  })
  return true
}

/**
 * A crawler indexes what its renderer ends up with. When that renderer misses
 * a chunk, the page the server rendered is still the right answer, so keep it.
 */
function keepServerRenderedPage(nuxtApp) {
  // NuxtLink prefetches each link that scrolls into view. Googlebot lays the
  // page out in one very tall viewport, so that is every link on it: dozens of
  // chunks the page does not need, each a chance to fail. Links still prefetch
  // on interaction, and a crawler does not interact.
  nuxtApp._observer = { observe: () => () => {} }

  // Nuxt shows its error page when the first navigation cannot load its code
  // (pages/runtime/plugins/router.js) or a component fails while hydrating.
  // The server already rendered this page, so drop the error instead. The
  // watcher is synchronous so the error page never renders in between.
  watch(
    () => nuxtApp.payload?.error,
    (error) => {
      if (!error || !isChunkFailure(error)) return
      try {
        nuxtApp.runWithContext(() => clearError())?.catch?.(() => {})
      } catch {
        // Nothing more to do; the mount hold below still keeps the page.
      }
    },
    { immediate: true, flush: 'sync' },
  )
}

function inFrame() {
  try {
    return window.self !== window.top
  } catch {
    // A cross-origin parent refuses even the comparison; that is a frame.
    return true
  }
}

/** Reloads spent so far in the cycle for `path`, as far as this document can tell. */
function reloadsSpentFor(path) {
  const attempt = readRecoveryAttempt()
  return attempt && attempt.path === path && recoveryStateFor(path) !== 'fresh' ? attemptsSpent(attempt) : 0
}

/**
 * A page that never starts throws nothing, so nothing above sees it. Count the
 * time it is looked at, and when it is plainly stuck, report it and spend the
 * same reload budget a broken chunk would; once that is spent, say so on the
 * page, with a way to try again.
 *
 * Only for a page the server rendered: there is something on screen to keep,
 * and hydration finishing is a signal Nuxt gives. Never inside a frame, where
 * a form is embedded in someone else's page and reloading it is theirs to
 * decide, and never in development, where the first compile is this slow.
 */
function watchFirstMount(nuxtApp) {
  if (import.meta.dev || inFrame() || !isServerRenderedDocument(nuxtApp)) return

  let started = false
  const watchdog = startMountWatchdog({
    onStall(evidence) {
      if (started || reloadScheduled || mcpContinuationInProgress()) return
      const path = currentDocumentPath()
      const key = path.split('#')[0]
      const state = recoveryStateFor(key)
      // A broken chunk on this page already scheduled the reload.
      if (state === 'pending') return
      const details = { ...evidence, reloads_spent: reloadsSpentFor(key) }

      if (state === 'exhausted') {
        keepTypedAnswers()
        reportPageNotMounted('gave_up', details)
        showStalledPageNotice()
        return
      }
      reportPageNotMounted('reloading', details).then(() => {
        if (!started) recoverAt(path)
      })
    },
  })

  const off = nuxtApp.hook('app:suspense:resolve', () => {
    started = true
    watchdog.stop()
    removeStalledPageNotice()
    off?.()
  })
}

function recoverForPeople(nuxtApp) {
  const router = nuxtApp.$router
  const base = String(nuxtApp.$config?.app?.baseURL || '/').replace(/\/+$/, '')

  watchFirstMount(nuxtApp)

  // The error page is about to replace a page whose code did not load: the
  // first navigation failed, or a component failed while hydrating. The route
  // may not have resolved yet, so reload at the address the browser shows.
  watch(
    () => nuxtApp.payload?.error,
    (error) => {
      if (error && isChunkFailure(error)) recoverAt(currentDocumentPath())
    },
    { immediate: true, flush: 'sync' },
  )

  // A navigation could not load the page it was going to.
  router?.onError?.((error, to) => {
    if (!isChunkFailure(error)) return
    recoverAt(to?.fullPath ? `${base}${to.fullPath}` : currentDocumentPath())
  })

  // A newer build is live. Pick it up on the next navigation rather than
  // waiting for one of its chunks to go missing (as `nuxt:chunk-reload` did).
  nuxtApp.hook('app:manifest:update', () => {
    router?.beforeResolve?.((to) => {
      if (mcpContinuationInProgress()) return
      reloadNuxtApp({ path: `${base}${to.fullPath}`, persistState: true })
    })
  })
}

export default defineNuxtPlugin({
  name: 'formy:chunk-recovery',
  hooks: {
    'app:chunkError'({ error } = {}) {
      trackChunkError(error)
    },
    'app:error'(error) {
      if (!isAutomatedClient()) {
        // The app could not start, or the page could not hydrate, because code
        // it needs did not load. Reload at the address the browser shows. This
        // also covers a plugin that failed before this plugin's setup ran.
        if (isChunkFailure(error)) recoverAt(currentDocumentPath())
        return
      }
      if (mountStarted) return
      preMountError ||= error ?? true
      if (headGuardInstalled) return
      const nuxtApp = tryUseNuxtApp()
      if (!isServerRenderedDocument(nuxtApp)) return
      // Nuxt flushes the head on `app:error`, which would put the error page's
      // title and robots over the server-rendered ones before anything mounts.
      try {
        const head = injectHead(nuxtApp)
        if (!head?.hooks) return
        head.hooks.hook('dom:beforeRender', (context) => {
          if (preMountError && !mountStarted) context.shouldRender = false
        })
        headGuardInstalled = true
      } catch {
        // No head instance yet, so nothing can be flushed; a later error retries.
      }
    },
    'app:beforeMount'() {
      if (preMountError && isAutomatedClient() && isServerRenderedDocument(tryUseNuxtApp())) {
        // Mounting now would hydrate the server HTML against an app that could
        // not resolve the page, which replaces it with an empty or error page.
        // The server HTML is complete, so leave it as it is.
        console.warn('[formy] Kept the server-rendered page: the app could not start in this browser.')
        return new Promise(() => {})
      }
      mountStarted = true
    },
    'app:mounted'() {
      markAppMounted()
    },
  },
  setup(nuxtApp) {
    if (isAutomatedClient()) {
      keepServerRenderedPage(nuxtApp)
      return
    }
    recoverForPeople(nuxtApp)
  },
})
