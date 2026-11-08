import { computed, toValue } from 'vue'
import { formsApi } from '~/api/forms'

/**
 * The author's monthly AI allowance, shared by every surface that spends it.
 *
 * There are four of those — build-with-AI, add-a-field, write-a-formula and the
 * form chat — and until now none of them said anything about the allowance.
 * That is the wrong shape for a metered feature: the first sign of running out
 * was a request being refused, which reads as the feature breaking rather than
 * as a limit being reached.
 *
 * Held in `useState` rather than a module ref so it is shared across surfaces
 * without leaking between requests during SSR. Every AI response carries the
 * post-charge figure, so the counter stays live from the answer itself; the
 * fetch here is only for the first look, before anything has been spent.
 */

const STATE_KEY = 'ai-generation-quota'

// Shared across every caller in one client, so two surfaces opening at once
// make one request rather than two. Module scope is safe here because it only
// ever holds a request for the length of that read — the state itself lives
// in `useState`, which is what must not leak between SSR requests. Every call
// site is client-only (a mount, a watch on user interaction, a failure path),
// so no SSR request ever observes it.
let inFlight = null

// Counts charges applied while a read is in flight.
//
// A read issued before a charge can resolve after it: the modal fires
// `refresh()` on open, the user sends immediately, and `POST /forms/ai/chat`
// returns as soon as the job is dispatched — routinely beating a slow
// `GET /forms/ai/usage`. The stale response would then put the pre-charge
// figure back, and the counter would say the message was free.
let chargeGeneration = 0

/**
 * The refusal an organisation's paused pool would answer with, for a surface
 * that already knows the next request will be refused and should say so
 * without sending it. Same shape as the server's 403, so it goes through the
 * same `openPlanLimitUpgrade` and reads the same: no upgrade, since a plan is
 * not what fixes it.
 *
 * @param {object|null} quota a contract-scope `ai_usage` payload
 */
export function contractQuotaRefusal(quota) {
  return {
    type: 'plan_limit',
    code: 'enterprise_ai_quota',
    feature: 'ai_units',
    limit: quota?.limit ?? null,
    current: quota?.used ?? null,
    target_plan: null,
    context: {
      scope: 'contract',
      reason: quota?.paused_manually ? 'paused' : 'exhausted',
      period_end: quota?.period_end ?? null,
    },
  }
}

/**
 * @param {object} [options]
 * @param {import('vue').MaybeRefOrGetter<number|string|null>} [options.workspaceId]
 *   The workspace on screen. Inside a workspace an enterprise contract covers,
 *   the figure is the organisation's pooled yearly quota rather than the
 *   author's month, so the read names it. Without one it is the author's own.
 */
export function useAiQuota(options = {}) {
  // `null` means "nothing to show": an unlimited tier, a self-hosted install
  // that meters nothing, or simply not loaded yet. Every consumer treats it as
  // "say nothing", which is the safe default for a counter.
  const quota = useState(STATE_KEY, () => null)
  const isLoading = useState(`${STATE_KEY}-loading`, () => false)
  /**
   * The tier's attachment ceilings, kept beside the counter because they
   * arrive on the same read.
   *
   * Separate state rather than a field on `quota`, which is null on an
   * unlimited tier and on self-hosted installs - both of which still have a
   * per-file and a combined-size ceiling the picker has to respect.
   */
  const limits = useState(`${STATE_KEY}-limits`, () => null)
  const hasLoaded = useState(`${STATE_KEY}-loaded`, () => false)

  const remaining = computed(() => (
    typeof quota.value?.remaining === 'number' ? quota.value.remaining : null
  ))

  /** The organisation's pool under an enterprise contract, not a monthly allowance. */
  const isContract = computed(() => quota.value?.scope === 'contract')

  /**
   * Whether the next request is certain to be refused.
   *
   * Deliberately not "remaining is falsy": `null` means unknown or unmetered,
   * and blocking on unknown would lock out an unlimited tier the moment a fetch
   * failed. Only a real zero blocks.
   *
   * A contract's pool is different: only a paused pool refuses. Under a
   * contract that lets AI run past its quota, nothing left is not "no".
   */
  const isExhausted = computed(() => (
    isContract.value ? quota.value?.paused === true : remaining.value === 0
  ))

  /** Adopt the post-charge figure an AI response reported. */
  function apply(payload) {
    if (payload && typeof payload.remaining === 'number') {
      // Invalidates any read already in flight: that read cannot have seen
      // this charge, so its answer is now older than what we already know.
      chargeGeneration += 1
      quota.value = payload
      hasLoaded.value = true
    }
  }

  /**
   * Read the current position.
   *
   * Always re-reads rather than caching: every call site is a deliberate user
   * action (opening the assistant, opening the field popover), the payload is
   * three integers, and a counter that is quietly a day old is worse than one
   * extra request. Concurrent callers share the in-flight promise.
   *
   * A failure is swallowed on purpose: this drives a counter, and no surface
   * should refuse to open because it could not render one.
   */
  function refresh() {
    const workspaceId = toValue(options.workspaceId) ?? null
    if (inFlight?.generation === chargeGeneration && inFlight.workspaceId === workspaceId) return inFlight.promise

    isLoading.value = true
    const request = { generation: chargeGeneration, workspaceId, promise: null }

    // Wrapped because callers include failure paths: a turn that errored
    // refreshes the counter on its way out, and a counter refresh must never
    // be the thing that replaces the real error. `usage()` throwing
    // synchronously would do exactly that, which the `.catch()` below cannot
    // reach.
    request.promise = Promise.resolve()
      .then(() => (workspaceId ? formsApi.ai.usage({ params: { workspace_id: workspaceId } }) : formsApi.ai.usage()))
      .then((response) => {
        // A charge landed while this was in flight, so the server had not
        // counted it when it answered. Keep the figure the charge reported.
        if (request.generation !== chargeGeneration) return quota.value

        quota.value = response?.ai_usage ?? null
        if (response?.ai_limits) limits.value = response.ai_limits
        hasLoaded.value = true
        return quota.value
      })
      .catch(() => quota.value)
      .finally(() => {
        // A refresh after a charge supersedes the invalidated read. Its older
        // finalizer must not break de-duplication for the replacement request.
        if (inFlight === request) {
          isLoading.value = false
          inFlight = null
        }
      })

    inFlight = request
    return request.promise
  }

  return {
    quota,
    limits,
    remaining,
    isContract,
    isExhausted,
    hasLoaded,
    apply,
    refresh,
  }
}
