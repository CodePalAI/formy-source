import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { authApi } from '~/api/auth'
import { readableServerMessage } from '~/lib/server-message.js'
import { billingUpdating } from '~/lib/billing-updating.js'
import { trialPlanLabel, trialDateLabel, freeSignedAllowance } from '~/composables/usePlanTrial'
import { minimumFamilyForScenario, scenarioForPlanFeature } from '~/lib/plan/feature-gates.js'

// "Offer shown" is logged once per surface per page load, not on every render.
const shownSurfaces = new Set()

// When a wall last asked the API whether the account has a form yet.
let lastFormCheck = 0
const FORM_CHECK_INTERVAL_MS = 30 * 1000

const TRIAL_FAMILY_RANK = Object.freeze({ free: 0, lite: 1, basic: 2, pro: 3, enterprise: 4 })

// Walls the trial cannot open. Bulk send, SMS and teammates are held back until
// someone pays; workspaces and SSO are not a workspace plan at all; the rest
// are not plan walls (they are free, or a per-request size).
const TRIAL_UNCOVERED_SCENARIOS = new Set([
  'bulk_send',
  'phone_delivery',
  'messaging_credits',
  'team_seats',
  'team_invites',
  'included_seats',
  'workspaces',
  'sso',
  'ai_generation',
  'ai_prompt_chars',
  'response_summary',
])

/**
 * Whether starting the trial would actually open the wall someone just hit.
 * Offering it for a wall it leaves standing would be a broken promise, so a
 * wall above the trial's plan, or one the trial holds back, gets no offer. An
 * upgrade opened without a wall (someone browsing plans) is covered.
 */
export function trialCoversWall({ tier, scenario = null, plan = null } = {}) {
  if (!tier) return false
  const resolved = scenario ? scenarioForPlanFeature(scenario) : null
  if (resolved && TRIAL_UNCOVERED_SCENARIOS.has(resolved)) return false
  if (!resolved && !plan) return true
  const required = plan || minimumFamilyForScenario(resolved)
  const requiredRank = TRIAL_FAMILY_RANK[required]
  if (requiredRank === undefined || requiredRank < 1) return false
  return requiredRank <= (TRIAL_FAMILY_RANK[tier] ?? 0)
}

/**
 * "a, b and c" in the reader's language. Hebrew attaches "and" to the last
 * item, with a hyphen before a Latin word or a number ("ו-SMS"); English
 * capitalises the list, which opens its sentence.
 */
export function joinTrialList(items, locale = 'he') {
  const list = items.filter(Boolean)
  if (list.length === 0) return ''
  if (locale === 'he') {
    if (list.length === 1) return list[0]
    const last = list[list.length - 1]
    const and = /^[A-Za-z0-9]/.test(last) ? 'ו-' : 'ו'
    return `${list.slice(0, -1).join(', ')} ${and}${last}`
  }
  const joined = list.length === 1
    ? list[0]
    : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
  return joined.charAt(0).toUpperCase() + joined.slice(1)
}

/**
 * What the trial improves over Free, one line each, from an offer payload's
 * `reasons` (computed by the API from the plan catalogue). A reason the
 * catalogue gained before the copy did is left out rather than shown as a
 * raw key.
 */
export function trialReasonLabels(t, offer) {
  return (offer?.reasons ?? []).map((reason) => {
    if (reason?.key === 'signed_submissions_limit') {
      return reason.trial === null || reason.trial === undefined
        ? t('dashboard.plan_trial.offer.reasons.signed_submissions_unlimited', { free: reason.free })
        : t('dashboard.plan_trial.offer.reasons.signed_submissions_limit', { trial: reason.trial, free: reason.free })
    }
    const key = `dashboard.plan_trial.offer.reasons.${reason?.key}`
    const label = t(key)
    return label === key ? '' : label
  }).filter(Boolean)
}

/** What the trial holds back until a payment, as one sentence, or ''. */
export function trialWithheldLabel(t, locale, offer) {
  const items = (offer?.withheld ?? []).map((feature) => {
    const key = `dashboard.plan_trial.offer.withheld_items.${feature}`
    const label = t(key)
    return label === key ? '' : label
  }).filter(Boolean)
  if (items.length === 0) return ''
  return t('dashboard.plan_trial.offer.withheld', { list: joinTrialList(items, locale) })
}

/**
 * The no-card trial, while it is on offer.
 *
 * The owner of a Free account who has built a form can opt in
 * (`user.plan_trial_offer`). Unasked, it is offered only to someone with a
 * published signature form; everyone else meets it only at a plan wall they
 * ran into themselves. Where publishing a signature form starts the trial by
 * itself (`starts_on_publish`, the API's `hybrid` mode), the share page says
 * so instead of offering it for that form (see usePlanTrialArrival). The reasons come from the API, computed from the
 * plan catalogue, so the copy cannot promise a limit the plan does not have.
 */
export function usePlanTrialOffer() {
  const authStore = useAuthStore()
  const { t, locale } = useI18n()
  let queryClient = null
  try {
    queryClient = useQueryClient()
  } catch {
    queryClient = null
  }

  const offer = computed(() => authStore.user?.plan_trial_offer || null)
  const available = computed(() => Boolean(offer.value?.eligible))
  const hasSignatureForm = computed(() => Boolean(offer.value?.has_signature_form))
  // Any form counts for opening the trial at a wall; a signature form is one.
  const hasForm = computed(() => Boolean(offer.value?.has_form) || hasSignatureForm.value)
  const dismissed = computed(() => Boolean(offer.value?.dismissed_at))
  const tier = computed(() => offer.value?.tier ?? null)
  const planName = computed(() => trialPlanLabel(t, tier.value))
  const days = computed(() => Number(offer.value?.days ?? 0))
  const endsAtLabel = computed(() => trialDateLabel(offer.value?.ends_at_if_started))

  const title = computed(() => (available.value
    ? t('dashboard.plan_trial.offer.title', { plan: planName.value, count: days.value }, days.value)
    : ''))

  const signedReason = computed(() => (offer.value?.reasons ?? [])
    .find(reason => reason?.key === 'signed_submissions_limit') ?? null)
  const freeSigned = computed(() => freeSignedAllowance(signedReason.value?.free))
  const trialSigned = computed(() => {
    const value = signedReason.value?.trial
    return value === null || value === undefined ? null : Number(value)
  })

  const reasons = computed(() => trialReasonLabels(t, offer.value))

  const withheldLabel = computed(() => trialWithheldLabel(t, locale.value, offer.value))

  const starting = ref(false)
  const dismissing = ref(false)
  const error = ref('')

  const logEvent = (name, properties = {}) => {
    useAmplitude().logEvent(name, { tier: tier.value, ...properties })
  }

  // Each answer returns the same account `GET /user` does; swap it in so the
  // badge, the sidebar and every plan gate move together.
  const applyUser = (user, { workspaces = true } = {}) => {
    if (!user) return
    queryClient?.setQueryData(['user'], user)
    authStore.updateUser(user)
    if (workspaces) queryClient?.invalidateQueries({ queryKey: ['workspaces'] })
  }

  /**
   * The account was loaded with the page, so a first form built since then is
   * not in it yet. A wall that would offer the trial asks once more, quietly,
   * before deciding there is nothing to offer. Resolves to `hasForm`.
   */
  const confirmHasForm = () => {
    if (!available.value || hasForm.value) return Promise.resolve(hasForm.value)
    const now = Date.now()
    if (now - lastFormCheck < FORM_CHECK_INTERVAL_MS) return Promise.resolve(false)
    lastFormCheck = now
    return authApi.user.get()
      .then((user) => {
        applyUser(user, { workspaces: false })
        return hasForm.value
      })
      .catch(() => false)
  }

  const markShown = (surface, properties = {}) => {
    if (!surface || shownSurfaces.has(surface)) return
    shownSurfaces.add(surface)
    logEvent('plan_trial_offer_shown', { ...properties, surface })
  }

  /** Resolves to the API response when the trial is on, or null. */
  const start = ({ surface = null, formId = null, properties: extra = {} } = {}) => {
    if (starting.value) return Promise.resolve(null)
    starting.value = true
    error.value = ''
    const properties = { ...extra, surface }

    return authApi.planTrial.start({ surface, form_id: formId })
      .then((response) => {
        applyUser(response?.user)
        logEvent('plan_trial_offer_accepted', { ...properties, already_started: response?.started === false })
        return response
      })
      .catch((failure) => {
        // A 422 still carries the account, so a stale offer disappears.
        applyUser(failure?.data?.user)
        // A re-seal's entitlement write freeze: the offer stays, and so does
        // its button, which is the "try again".
        error.value = billingUpdating(failure)
          ? `${t('billing_updating.title')}. ${t('billing_updating.description')}`
          : readableServerMessage(failure, { locale: locale.value }) || t('dashboard.plan_trial.offer.error')
        return null
      })
      .finally(() => {
        starting.value = false
      })
  }

  const dismiss = ({ surface = null } = {}) => {
    if (dismissing.value) return Promise.resolve(null)
    dismissing.value = true
    logEvent('plan_trial_offer_dismissed', { surface })

    return authApi.planTrial.dismissOffer(surface)
      .then((response) => {
        applyUser(response?.user)
        return response
      })
      .catch(() => null)
      .finally(() => {
        dismissing.value = false
      })
  }

  // How many trial cards and notices are in the page itself (the offer, the
  // "ending" and "ended" notices). While one is, the sidebar card steps back,
  // so one screen never says the same thing twice.
  const inlineCount = useState('plan_trial_inline', () => 0)
  const inlineShown = computed(() => inlineCount.value > 0)

  /** Counts a card or notice while `visible` is truthy; call in its setup. */
  const trackInline = (visible) => {
    let counted = false
    const sync = (on) => {
      if (on === counted) return
      counted = on
      inlineCount.value = Math.max(0, inlineCount.value + (on ? 1 : -1))
    }
    watch(visible, value => sync(Boolean(value)), { immediate: true })
    onBeforeUnmount(() => sync(false))
  }

  return {
    offer,
    available,
    hasSignatureForm,
    hasForm,
    dismissed,
    tier,
    planName,
    days,
    endsAtLabel,
    title,
    freeSigned,
    trialSigned,
    reasons,
    withheldLabel,
    starting,
    dismissing,
    error,
    markShown,
    start,
    dismiss,
    applyUser,
    confirmHasForm,
    inlineShown,
    trackInline,
  }
}
