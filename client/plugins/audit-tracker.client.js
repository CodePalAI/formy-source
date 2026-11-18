/**
 * Feeds the platform event log from the browser.
 *
 * The API can only see requests, and a Nuxt route change is not one — so
 * without this plugin the audit log's page-view category would be empty on a
 * site that is almost entirely client-side navigation. It also carries the
 * events that only exist as an *intent* in the UI: opening checkout, running a
 * search, opening the form editor.
 *
 * Everything here is best-effort and silent. Tracking must never be the reason
 * a page fails to render.
 */

import { configureAuditTracking, trackAuditEvent, setAuditTrackingLocale } from '~/lib/audit/track.js'
import { useQueryClient } from '@tanstack/vue-query'
import { ensureVisitorId } from '~/lib/audit/visitor.js'
import { redactPath, redactUrl } from '~/lib/audit/redact.js'
import { authoringFormId, authoringPath, authoringPayload, authoringQueryKey, isIgnoredView } from '~/lib/audit/routes.js'
import { isTemplateSelectionActorAllowed, listenForTemplateSelections } from '~/lib/audit/public-template.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

/** The current location, redacted. */
function redactedHref() {
  return redactUrl(window.location.href)
}

const CHECKOUT_VIEW_ROUTES = {
  pricing: ['pricing.viewed', '/pricing', {}],
  'subscriptions-success': ['checkout.return_viewed', '/subscriptions/success', { return_status: 'success' }],
  'subscriptions-error': ['checkout.return_viewed', '/subscriptions/error', { return_status: 'error' }],
}

/**
 * The query keys this app uses for user-typed search text. Pulled out of the
 * route so a search shows up as a searchable column rather than being buried
 * inside a URL nobody can filter on.
 */
function searchTerm(query) {
  for (const key of ['q', 'query', 'search', 's', 'term']) {
    const value = query?.[key]
    const text = Array.isArray(value) ? value[0] : value
    if (typeof text === 'string' && text.trim() !== '') return text.trim().slice(0, 255)
  }
  return null
}

export default defineNuxtPlugin((nuxtApp) => {
  if (mcpTelemetryBlocked()) {
    configureAuditTracking({ enabled: false })
    return
  }
  const config = useRuntimeConfig()
  const router = useRouter()
  const isIframe = useIsIframe()
  if (config.public.audit?.tracking === false || isIframe) {
    configureAuditTracking({ enabled: false })
    return
  }
  const actor = useCurrentActor()
  const authStore = useAuthStore()
  const queryClient = useQueryClient()
  const checkoutEvidence = useCheckoutEvidence()
  const { logEvent } = useAmplitude()
  let stopTemplateSelections = null
  const templateAllowed = () => isTemplateSelectionActorAllowed({
    user: actor.user.value, token: actor.token.value, impersonating: authStore.isImpersonating,
  })

  function authoringAllowed() {
    const user = actor.user.value
    if (authStore.isImpersonating || user?.admin || user?.moderator || user?.template_editor || user?.is_blocked) return false
    if (actor.token.value && !user) return false
    return router.currentRoute.value.name === 'forms-create-guest'
      || Boolean(actor.isAuthenticated.value && actor.token.value && user?.id)
  }

  configureAuditTracking({
    baseUrl: config.public.apiBase,
    enabled: true,
    // Read lazily: the token arrives after login without the page reloading,
    // so capturing it once here would file every later event as a guest.
    token: () => actor.token.value || null,
    authoringAllowed,
    templateAllowed,
  })

  ensureVisitorId()

  // How long the previous page was open. Reported on the *next* view because
  // that is the first moment the duration is known.
  let openedAt = Date.now()
  let lastPath = null
  let lastTrackedSearch = null
  // The exit beacon only knows the path it is closing out, and the path alone
  // no longer decides whether a page is tracked. Remember the verdict instead.
  let lastIgnored = true
  let mounted = false
  let pageReady = false
  let previousRoute = null
  let activeAuthoring = null
  let privateCacheBarrier = new WeakMap()

  function exclude(path) {
    lastPath = path
    lastIgnored = true
    activeAuthoring = null
    lastTrackedSearch = null
    openedAt = Date.now()
  }

  function privateFormId(to) {
    const query = queryClient.getQueryCache().find({ queryKey: authoringQueryKey(to.params?.slug), exact: true })
    if (query && query.state.dataUpdateCount <= (privateCacheBarrier.get(query) ?? -1)) return null
    return authoringFormId(to, query?.state)
  }

  function report(to, from, { beacon = false } = {}) {
    if (!mounted || to.fullPath !== router.currentRoute.value.fullPath) return
    const path = to.path
    if (isIgnoredView(path, to.name)) {
      exclude(path)
      return
    }
    const canonical = authoringPath(path, to.name)
    if (canonical) {
      if (!authoringAllowed()) {
        exclude(null)
        return
      }
      const formId = canonical.includes('[form]') ? privateFormId(to) : null
      if (!pageReady || (canonical.includes('[form]') && formId === null)) {
        lastIgnored = true
        activeAuthoring = null
        openedAt = Date.now()
        return
      }
      const payload = authoringPayload(path, to.name, formId)
      activeAuthoring = { path, name: to.name, formId }
      lastIgnored = false
      if (lastPath !== path) {
        trackAuditEvent('navigation.page_view', payload)
        openedAt = Date.now()
        lastPath = path
      }
      return
    }

    // Replacing the query on the same path (opening a modal, changing a tab)
    // is not a new page. Search is handled separately below precisely because
    // it *is* worth its own row.
    const isSamePage = lastPath === path
    const now = Date.now()
    const duration = lastPath && !lastIgnored ? now - openedAt : null
    lastIgnored = false
    activeAuthoring = null

    if (!isSamePage) {
      const checkoutView = CHECKOUT_VIEW_ROUTES[String(to.name)]
      if (checkoutView) {
        checkoutEvidence.track(checkoutView[0], checkoutView[2], checkoutView[1])
      } else {
        trackAuditEvent(
          'navigation.page_view',
          {
            url: redactedHref(),
            path: redactPath(path),
            // Both branches are redacted. The `document.referrer` one matters
            // most: it is the branch taken on the landing page, which is exactly
            // when the previous URL is an external or emailed link — the kind
            // most likely to carry a token.
            referrer: from?.fullPath && from.fullPath !== to.fullPath
              ? redactUrl(from.fullPath, window.location.origin)
              : redactUrl(document.referrer) || null,
            search: searchTerm(to.query),
            durationMs: duration,
            properties: { route: String(to.name || '') },
          },
          { beacon },
        )
      }
      openedAt = now
      lastPath = path
      lastTrackedSearch = searchTerm(to.query)
      return
    }

    // Same page, new search term: the search is the event.
    const term = searchTerm(to.query)
    if (term && term !== lastTrackedSearch) {
      trackAuditEvent('navigation.search', {
        url: redactedHref(),
        path: redactPath(path),
        search: term,
        properties: { route: String(to.name || '') },
      })
      lastTrackedSearch = term
    }
  }

  nuxtApp.hook('app:mounted', () => {
    stopTemplateSelections ||= listenForTemplateSelections({
      document, location: () => window.location, allowed: templateAllowed,
      emit: (event, payload) => {
        trackAuditEvent(event, payload)
        // Reuse the selection boundary, but never forward its raw template slug.
        logEvent(event, {
          template_contract: payload.properties.template_contract,
          source_family: payload.properties.source_family,
        })
      },
    })
    mounted = true
    pageReady = true
    setAuditTrackingLocale(nuxtApp.$i18n?.locale?.value || null)
    // `afterEach` does not fire for the page the visitor landed on, and the
    // landing page is the one that tells you where they came from.
    report(router.currentRoute.value, null)
  })

  router.afterEach((to, from, failure) => {
    if (failure) return
    previousRoute = from
    if (to.path !== from?.path) {
      pageReady = false
      activeAuthoring = null
    }
    // The title updates after the route resolves; reading it a tick later is
    // the difference between a useful label and the previous page's name.
    nextTick(() => report(to, from))
  })

  function pageFinished() {
    pageReady = true
    report(router.currentRoute.value, previousRoute)
  }
  nuxtApp.hook('page:finish', pageFinished)
  // Nuxt reuses the editor's page key when create becomes edit; that path can
  // finish loading without resolving a new Suspense boundary.
  nuxtApp.hook('page:loading:end', pageFinished)

  const unsubscribe = queryClient.getQueryCache().subscribe(({ query }) => {
    const to = router.currentRoute.value
    const key = authoringQueryKey(to.params?.slug)
    if (query.queryKey.length === key.length && query.queryKey.every((part, index) => part === key[index])) {
      report(to, previousRoute)
    }
  })
  const stopActorWatch = watch(
    [
      () => actor.user.value?.id,
      () => Boolean(actor.user.value?.admin),
      () => Boolean(actor.user.value?.moderator),
      () => Boolean(actor.user.value?.is_blocked),
      () => Boolean(actor.token.value),
      () => authStore.isImpersonating,
      () => Boolean(actor.user.value?.template_editor),
    ],
    (_current, previous) => {
      // Cached success from another identity is not proof of this actor's
      // private page load. Initial resolution of an already-present bearer,
      // however, must not invalidate that same actor's just-loaded form.
      if (previous[0] != null || previous[4] === false) {
        privateCacheBarrier = new WeakMap(
          queryClient.getQueryCache().findAll({ queryKey: ['forms', 'private', 'slug'] })
            .map(query => [query, query.state.dataUpdateCount]),
        )
      }
      exclude(null)
      report(router.currentRoute.value, previousRoute)
    },
  )

  // The last view of a session never gets a "next page" to carry its duration,
  // so it is closed out here. `pagehide` fires in cases `beforeunload` does not
  // (bfcache, mobile app switching), and `visibilitychange` covers the tab that
  // is simply abandoned rather than closed.
  if (typeof document !== 'undefined') {
    const close = () => {
      if (!lastPath || lastIgnored || lastPath !== router.currentRoute.value.path) return
      const openMs = Date.now() - openedAt
      if (openMs < 1000) return
      if (activeAuthoring) {
        const { path, name, formId } = activeAuthoring
        if (!authoringAllowed() || (formId && privateFormId(router.currentRoute.value) !== formId)) return
        trackAuditEvent('navigation.page_view', {
          ...authoringPayload(path, name, formId, 'exit'),
          durationMs: openMs,
        }, { beacon: true })
        openedAt = Date.now()
        return
      }
      trackAuditEvent(
        'navigation.page_view',
        {
          // Redacted like every other reported path. Without this, closing the
          // tab on a `/password/reset/{token}` page files the live token in the
          // audit log — the exact leak `redactPath` exists to prevent.
          path: redactPath(lastPath),
          durationMs: openMs,
          properties: { phase: 'exit' },
        },
        { beacon: true },
      )
      // Reset so a tab that is hidden and shown repeatedly does not emit an
      // exit row every time it loses focus.
      openedAt = Date.now()
    }

    window.addEventListener('pagehide', close)
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') close()
    }
    document.addEventListener('visibilitychange', visibilityChanged)
    nuxtApp.vueApp.onUnmount(() => {
      stopTemplateSelections?.()
      unsubscribe()
      stopActorWatch()
      window.removeEventListener('pagehide', close)
      document.removeEventListener('visibilitychange', visibilityChanged)
    })
  }
})
