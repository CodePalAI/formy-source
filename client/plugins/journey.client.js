import { useQueryClient } from '@tanstack/vue-query'
import { authoringQueryKey } from '~/lib/audit/routes.js'
import { createActiveClock, HEARTBEAT_MS, SESSION_IDLE_MS } from '~/lib/journey/clock.js'
import { journeyActor, journeyPage, replayPageAllowed, clickAction, journeyReferrer } from '~/lib/journey/policy.js'
import { createJourneyTransport, readJourneyContext, writeJourneyContext, newJourneyId } from '~/lib/journey/context.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

export default defineNuxtPlugin((nuxtApp) => {
  if (mcpTelemetryBlocked()) return
  const config = useRuntimeConfig()
  if (config.public.journey?.enabled === false || useIsIframe() || !globalThis.crypto?.randomUUID) return
  const router = useRouter()
  const actor = useCurrentActor()
  const auth = useAuthStore()
  const queryClient = useQueryClient()
  const publicContext = useState('journey-page-context', () => null)
  const transport = createJourneyTransport(config.public.apiBase)
  const tabId = newJourneyId()
  let mounted = false
  let pageReady = false
  let pageForeground = false
  let generation = 0
  let context = null
  let provisioning = null
  let failed = false
  let visit = null
  let visitPath = null
  let clock = null
  let lastSnapshot = null
  const snapshots = new WeakMap()
  let recorder = null
  let pending = []
  let writing = null
  let interval = null
  let lastInteraction = Date.now()
  let priorActor = 'unknown'
  let priorToken = null
  let cacheBarrier = new WeakMap()

  function actorKey() {
    return journeyActor({
      user: actor.user.value, token: actor.token.value,
      impersonating: auth.isImpersonating, local: actor.isLocalActorMode.value,
    })
  }

  function foreground() {
    return document.visibilityState === 'visible' && document.hasFocus()
  }

  function remember(next) {
    context = next
    try {
      writeJourneyContext(next)
    } catch {
      transport.report()
    }
  }

  function stored() {
    try {
      return readJourneyContext()
    } catch {
      transport.report()
      return null
    }
  }

  function queueSnapshot(ended = false) {
    if (!visit || !clock) return
    const observed = Date.now()
    const snapshot = {
      ...visit, type: 'visit', active_ms: Math.min(clock.read(), Math.max(0, observed - Date.parse(visit.started_at))),
      observed_at: new Date(observed).toISOString(), ended,
    }
    if (lastSnapshot?.id === snapshot.id && lastSnapshot.active_ms === snapshot.active_ms
      && lastSnapshot.ended === ended && lastSnapshot.replay_status === snapshot.replay_status) return
    lastSnapshot = snapshot
    snapshots.set(visit, snapshot)
    // Keep one cumulative update per visit, not one row per heartbeat.
    pending = pending.filter(event => event.type !== 'visit' || event.id !== snapshot.id)
    pending.push(snapshot)
    if (pending.length > 100) {
      pending = pending.filter(event => event.type === 'visit').slice(-20)
      stopReplay('incomplete')
      transport.report()
    }
  }

  function flush({ close = false, token = actor.token.value, keepalive = false } = {}) {
    if (!context || !pending.length && !close) return Promise.resolve()
    const epoch = generation
    if (writing && !close) return writing.then(() => {
      if (epoch === generation) return flush({ token, keepalive })
    })
    const captured = context
    // Clicks may resume after a long idle gap; persist their fresh visit window first.
    const events = [...pending.filter(event => event.type === 'visit'), ...pending.filter(event => event.type === 'click')]
    pending = []
    const batches = events.length ? Array.from({ length: Math.ceil(events.length / 50) }, (_, index) => events.slice(index * 50, (index + 1) * 50)) : [[]]
    const request = batches.reduce((previous, batch, index) => previous.then(() => transport.post('events', {
      context_token: captured.token, events: batch,
      ...(close && index === batches.length - 1 ? { close: true } : {}),
    }, token, keepalive)), writing || Promise.resolve())
      .catch(() => {
        // Bounded loss, not persistent retries or calls through auth-expiry UX.
        transport.report()
        if (epoch === generation) {
          if (visit) visit.replay_status = 'incomplete'
          stopReplay('incomplete')
        }
        return false
      })
      .finally(() => { if (writing === request) writing = null })
    writing = request
    return request
  }

  function stopReplay(reason = null) {
    const current = recorder
    recorder = null
    current?.stop(reason)
  }

  function closeVisit() {
    stopReplay()
    queueSnapshot(true)
    visit = null
    visitPath = null
    clock = null
    lastSnapshot = null
  }

  function ensureContext(key) {
    if (context) return Promise.resolve(context)
    if (provisioning) return provisioning
    const epoch = generation
    const bearer = actor.token.value
    const referrer = journeyReferrer(document.referrer)
    const previous = stored()
    const reusable = previous && (previous.actor === key || previous.actor === 'guest')
    provisioning = (reusable
      ? Promise.resolve(previous)
      : transport.post('contexts', referrer ? { referrer_host: referrer } : {}, bearer).then((response) => {
          if (typeof response?.token !== 'string' || !Number.isFinite(Date.parse(response.expires_at))
            || typeof response.policy?.enabled !== 'boolean') throw new Error('Invalid journey context')
          return {
            token: response.token, expires: Date.parse(response.expires_at),
            policy: response.policy, actor: key,
          }
        }))
      .then((value) => {
        if (epoch !== generation || key !== actorKey()) return null
        if (reusable) {
          return transport.post('events', {
            context_token: value.token, events: [],
            ...(value.actor === 'guest' && key !== 'guest' ? { associate: true } : {}),
          }, bearer).then((response) => {
            if (typeof response?.policy?.enabled !== 'boolean'
              || typeof response.policy.public_enabled !== 'boolean'
              || typeof response.policy.replay_enabled !== 'boolean') throw new Error('Invalid journey policy')
            return { ...value, actor: key, policy: response.policy }
          })
        }
        return value
      })
      .then((value) => {
        if (value && epoch === generation && key === actorKey()) remember(value)
        return epoch === generation ? value : null
      })
      .catch(() => {
        if (epoch === generation) failed = true
        transport.report()
        return null
      })
      .finally(() => { if (epoch === generation) provisioning = null })
    return provisioning
  }

  function pageDescriptor() {
    const route = router.currentRoute.value
    let proof = publicContext.value?.path === route.path ? publicContext.value.proof : null
    const query = queryClient.getQueryCache().find({ queryKey: authoringQueryKey(route.params?.slug), exact: true })
    if (query?.state.status === 'success' && query.state.fetchStatus === 'idle'
      && !query.state.isInvalidated && query.state.dataUpdateCount > (cacheBarrier.get(query) ?? -1)
      && query.state.data?.slug === route.params?.slug) {
      proof = query.state.data.journey_context
    } else if (visitPath === route.path && query && query.state.status !== 'error'
      && (query.state.fetchStatus !== 'idle' || query.state.isInvalidated)) {
      proof = visit?.form_context
    }
    return journeyPage(route, proof)
  }

  function startReplay(current) {
    if (config.public.journey?.replay !== true || context?.policy?.replay_enabled !== true) return
    if (!replayPageAllowed(current.path)) {
      current.replay_status = 'privacy'
      return
    }
    const epoch = generation
    const captured = context
    const token = actor.token.value
    // Persist the visit first; the recorder never uploads before its parent.
    void flush().then(() => {
      if (current.replay_status === 'incomplete') return null
      return import('~/lib/journey/replay.js')
    }).then((module) => {
      if (!module) return
      const { createJourneyRecorder } = module
      if (epoch !== generation || visit !== current || !foreground()) return
      recorder = createJourneyRecorder({
        visit: current, document, window,
        upload: (body) => transport.post('replay-segments', { context_token: captured.token, ...body }, token),
        status: (value) => {
          current.replay_status = value
          if (visit === current) queueSnapshot()
          else if (epoch === generation && context === captured) {
            const final = snapshots.get(current)
            if (final?.ended) {
              const snapshot = { ...final, replay_status: value }
              snapshots.set(current, snapshot)
              pending = pending.filter(event => event.type !== 'visit' || event.id !== current.id)
              pending.push(snapshot)
              void flush({ token })
            }
          }
        },
      })
    }).catch(() => {
      current.replay_status = 'incomplete'
      transport.report()
    })
  }

  function reportPage() {
    if (!mounted || !pageReady || failed) return
    const key = actorKey()
    if (key === 'unknown' || key === 'excluded') return
    const route = router.currentRoute.value
    const page = pageDescriptor()
    if (!page) {
      closeVisit()
      void flush()
      return
    }
    if (visitPath === route.path) {
      if (page.form_context) visit.form_context = page.form_context
      return
    }
    const requestedPath = route.path
    const epoch = generation
    void ensureContext(key).then((value) => {
      if (!value?.policy?.enabled || epoch !== generation || !pageReady
        || requestedPath !== router.currentRoute.value.path || visitPath === requestedPath) return
      if (['forms-slug', 'signing-token'].includes(page.route) && !value.policy.public_enabled) return
      closeVisit()
      if (!value.session || Date.now() - (value.activity || 0) >= SESSION_IDLE_MS) value.session = newJourneyId()
      value.activity = Date.now()
      remember(value)
      lastInteraction = Date.now()
      visitPath = requestedPath
      visit = {
        id: newJourneyId(), session_id: value.session, tab_id: tabId, ...page,
        started_at: new Date().toISOString(), replay_status: 'disabled',
      }
      clock = createActiveClock(() => performance.now(), foreground())
      queueSnapshot()
      startReplay(visit)
      void flush()
    }).catch(transport.report)
  }

  function resetActor() {
    const key = actorKey()
    const token = actor.token.value
    if (key === priorActor) {
      priorToken = token
      return
    }
    // The old visit closes with its old bearer; never tag its final interval
    // with the new user's identity. Guest-to-user association happens separately.
    closeVisit()
    const canAssociate = priorActor === 'guest' && !['guest', 'unknown', 'excluded'].includes(key)
    const old = context
    void flush({ close: Boolean(old && !canAssociate && key !== 'unknown'), token: priorToken, keepalive: true })
    if (old && !canAssociate && key !== 'unknown') remember(null)
    if (priorActor !== 'unknown') {
      cacheBarrier = new WeakMap(queryClient.getQueryCache()
        .findAll({ queryKey: ['forms', 'private', 'slug'] }).map(query => [query, query.state.dataUpdateCount]))
    }
    generation++
    context = null
    provisioning = null
    pending = []
    writing = null
    failed = false
    priorActor = key
    priorToken = token
    reportPage()
  }

  function interact(event) {
    if (!event.isTrusted || !pageForeground || !clock) return
    if (Date.now() - lastInteraction >= SESSION_IDLE_MS) {
      closeVisit()
      reportPage()
      return
    }
    lastInteraction = Date.now()
    if (context) context.activity = lastInteraction
    clock.interact()
    if (event.type === 'click') {
      const action = clickAction(event.target)
      if (action && pending.length < 100) {
        pending.push({ type: 'click', id: newJourneyId(), visit_id: visit.id, at: new Date().toISOString(), action })
      }
    }
  }

  function onForeground() {
    pageForeground = foreground()
    if (pageForeground && Date.now() - lastInteraction >= SESSION_IDLE_MS) {
      closeVisit()
      reportPage()
    }
    if (pageForeground) lastInteraction = Date.now()
    if (pageForeground && clock && context) context.activity = lastInteraction
    clock?.foreground(pageForeground)
    if (!pageForeground) stopReplay('incomplete')
    queueSnapshot()
    void flush({ keepalive: true })
  }

  function heartbeat() {
    if (!context || !visit) return
    if (context.expires <= Date.now()) {
      closeVisit()
      void flush({ close: true })
      remember(null)
      generation++
      pending = []
      writing = null
      reportPage()
      return
    }
    const browser = stored()
    // Another tab changed account/context: discard, never merge its stream.
    if (browser && browser.token !== context.token) {
      closeVisit()
      pending = []
      context = null
      generation++
      reportPage()
      return
    }
    queueSnapshot()
    if (clock?.isActive()) {
      context.activity = lastInteraction
      remember(context)
    }
    void flush()
  }

  const removeBefore = router.beforeEach(() => { stopReplay() })
  const removeAfter = router.afterEach((to, from, failure) => {
    if (failure) return
    if (to.path !== from.path) {
      closeVisit()
      void flush()
      pageReady = false
    }
    nextTick(reportPage)
  })
  const finished = () => { pageReady = true; reportPage() }
  nuxtApp.hook('page:finish', finished)
  nuxtApp.hook('page:loading:end', finished)
  const stopActor = watch([
    () => actor.user.value?.id, () => actor.token.value,
    () => actor.user.value?.admin, () => actor.user.value?.moderator,
    () => actor.user.value?.template_editor, () => actor.user.value?.is_blocked,
    () => auth.isImpersonating,
  ], resetActor, { flush: 'sync', immediate: true })
  const stopProof = watch(publicContext, reportPage)
  const unsubscribe = queryClient.getQueryCache().subscribe(({ query }) => {
    if (query.queryKey[0] === 'forms' && query.queryKey[1] === 'private') reportPage()
  })
  const inputEvents = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'click']
  const pagehide = () => {
    closeVisit()
    void flush({ keepalive: true })
  }
  const pageshow = () => { pageReady = true; reportPage() }

  nuxtApp.hook('app:mounted', () => {
    mounted = true
    pageReady = true
    pageForeground = foreground()
    inputEvents.forEach(name => window.addEventListener(name, interact, { passive: true, capture: true }))
    document.addEventListener('visibilitychange', onForeground)
    window.addEventListener('focus', onForeground)
    window.addEventListener('blur', onForeground)
    window.addEventListener('pagehide', pagehide)
    window.addEventListener('pageshow', pageshow)
    interval = window.setInterval(heartbeat, HEARTBEAT_MS)
    reportPage()
  })

  nuxtApp.vueApp.onUnmount(() => {
    pagehide()
    generation++
    window.clearInterval(interval)
    stopActor()
    stopProof()
    unsubscribe()
    removeBefore()
    removeAfter()
    inputEvents.forEach(name => window.removeEventListener(name, interact, { capture: true }))
    document.removeEventListener('visibilitychange', onForeground)
    window.removeEventListener('focus', onForeground)
    window.removeEventListener('blur', onForeground)
    window.removeEventListener('pagehide', pagehide)
    window.removeEventListener('pageshow', pageshow)
  })
})
