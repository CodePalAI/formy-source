/**
 * The signed-document allowance for one form, as every surface tells it.
 *
 * Reads the balance from the form's own workspace (`formPlanWorkspace`), which
 * the API fills from the account the quota is pooled across, and works out
 * what to say and what to offer:
 *
 * - billing actions only for the quota owner (`is_quota_owner`). Anyone else
 *   buying from these notices would start a second subscription beside the
 *   one that actually holds the allowance, so co-admins and members are asked
 *   to tell the account owner and can only compare plans;
 * - the next plan that lifts the limit, Unlimited (a conversation) from Pro;
 * - the no-card trial first, for a Free owner who can still take it.
 *
 * Nothing here blocks anything. Publishing always goes ahead when asked to.
 */
import { computed, defineAsyncComponent, toValue } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { workspaceApi } from '~/api/workspace'
import { formPlanWorkspace } from '~/lib/plan/feature-gates.js'
import { formatDateTime } from '~/lib/utils.js'
import { ltr } from '~/lib/bidi.js'
import { formatNumber } from '~/lib/billing/plan-presentation.js'
import {
  collectsSignedDocuments,
  signedAllowanceFrom,
  signedAllowanceNextPlan,
} from '~/lib/billing/signed-allowance.js'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { trialCoversWall, usePlanTrialOffer } from '~/composables/usePlanTrialOffer'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'

const REFRESH_TIMEOUT_MS = 2500
const CONSEQUENCE_SEEN_KEY = 'formy.signed_allowance.consequence_seen'
const SignedAllowancePublishDialog = defineAsyncComponent(() => import('~/components/dashboard/SignedAllowancePublishDialog.vue'))
// Once per page view and notice, however often a component re-renders.
const shownNotices = new Set()
// Live forms whose author has heard, this page view, that they now collect
// signatures.
const liveSignatureForms = new Set()

/**
 * True the first time it is asked about a form in this page view: a live form
 * that just started collecting signatures is pointed out once, however many
 * autosaves report it.
 */
export function firstLiveSignatureNotice(formId) {
  if (formId === null || formId === undefined) return false
  const key = String(formId)
  if (liveSignatureForms.has(key)) return false
  liveSignatureForms.add(key)
  return true
}

const resetDateLabel = (value, locale) => {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const options = date.getFullYear() === new Date().getFullYear()
    ? { day: 'numeric', month: 'long' }
    : { day: 'numeric', month: 'long', year: 'numeric' }
  return formatDateTime(value, locale, options) || null
}

/**
 * The strings every surface interpolates, numbers isolated left-to-right so
 * "18 מתוך 25" never reorders inside a right-to-left sentence.
 */
export function signedAllowanceLabels(allowance, { t, locale, tier = 'free', nextPlan = null } = {}) {
  if (!allowance) return null
  const window = allowance.window || (tier === 'free' ? 'month' : 'period')
  const periodKey = `signed_allowance.period.${window}`
  const period = t(periodKey)
  // During the signature-form trial the allowance ends with the trial, and a
  // fresh Free month starts: no billing period, nothing that "resets".
  const trialDate = resetDateLabel(allowance.trial?.endsAt, locale)
  const trialWords = trialDate ? { date: trialDate, free: ltr(formatNumber(allowance.trial.freeLimit ?? 0)) } : null
  return {
    remaining: ltr(formatNumber(allowance.remaining)),
    limit: ltr(formatNumber(allowance.limit)),
    used: ltr(formatNumber(allowance.used)),
    period: trialWords
      ? t('signed_allowance.period.trial')
      : (period === periodKey ? t('signed_allowance.period.period') : period),
    date: trialDate || resetDateLabel(allowance.resetsAt, locale),
    plan: nextPlan ? t(`plan_limits.plan_labels.${nextPlan}`) : null,
    trial: trialWords
      ? {
          endsOn: t('signed_allowance.trial.ends_on', trialWords),
          resumes: t('signed_allowance.trial.resumes', trialWords),
          consequence: t('signed_allowance.trial.consequence'),
        }
      : null,
  }
}

export function useSignedAllowance(formSource, { workspace: workspaceSource = null } = {}) {
  const { t, locale } = useI18n()
  const billingEnabled = useFeatureFlagRef('billing.enabled', false)
  const { current, workspaces } = useCurrentWorkspace()
  const { matrix } = usePlanMatrix()
  const trial = usePlanTrialOffer()

  const form = computed(() => toValue(formSource) || null)
  const workspace = computed(() => toValue(workspaceSource)
    || formPlanWorkspace(form.value, current.value, workspaces?.value || []))
  const collects = computed(() => collectsSignedDocuments(form.value))
  const allowance = computed(() => (billingEnabled.value ? signedAllowanceFrom(workspace.value) : null))
  const applies = computed(() => collects.value && allowance.value !== null)
  const state = computed(() => (applies.value ? allowance.value.state : null))
  const tier = computed(() => workspace.value?.plan_tier || 'free')
  const isQuotaOwner = computed(() => workspace.value?.is_quota_owner === true)
  const nextPlan = computed(() => signedAllowanceNextPlan(allowance.value, {
    matrix: matrix.value,
    currentTier: tier.value,
    interval: workspace.value?.plan_billing_interval || 'monthly',
  }))
  const contactSales = computed(() => nextPlan.value === 'enterprise')
  const canUpgrade = computed(() => isQuotaOwner.value && Boolean(nextPlan.value))
  const trialOffered = computed(() => isQuotaOwner.value
    && tier.value === 'free'
    && trial.available.value
    && trialCoversWall({ tier: trial.tier.value, scenario: 'signed_submissions' }))
  const labels = computed(() => signedAllowanceLabels(allowance.value, {
    t,
    locale: locale.value,
    tier: tier.value,
    nextPlan: nextPlan.value,
  }))

  const telemetry = (extra = {}) => ({
    state: state.value,
    tier: tier.value,
    is_quota_owner: isQuotaOwner.value,
    ...extra,
  })

  /** One `signed_allowance_notice_shown` per surface, state and form. */
  const trackShown = (surface) => {
    if (!applies.value || !surface || import.meta.server) return
    const key = `${surface}:${state.value}:${form.value?.id ?? 'new'}:${tier.value}:${isQuotaOwner.value}`
    if (shownNotices.has(key)) return
    shownNotices.add(key)
    useAmplitude().logEvent('signed_allowance_notice_shown', telemetry({ surface }))
  }

  const upgrade = () => {
    if (!allowance.value || !nextPlan.value) return undefined
    return openPlanLimitUpgrade({
      type: 'plan_limit',
      code: 'signed_submissions',
      feature: 'signed_submissions_limit',
      limit: allowance.value.limit,
      current: allowance.value.used,
      target_plan: nextPlan.value,
    }, { workspaceId: workspace.value?.id ?? null })
  }

  return {
    form,
    workspace,
    collects,
    allowance,
    applies,
    state,
    tier,
    isQuotaOwner,
    nextPlan,
    contactSales,
    canUpgrade,
    trialOffered,
    trial,
    labels,
    telemetry,
    trackShown,
    upgrade,
  }
}

/**
 * The consequence sentence ("once they're used, people can't sign until…")
 * is said on every Free account, and the first time each account publishes a
 * signature form on any plan. Remembered per account in this browser.
 */
export function useSignedAllowanceConsequence() {
  const justPublished = useState('signed-allowance-just-published', () => null)
  const { data: user } = useAuth().user()
  const storageKey = computed(() => (user.value?.id ? `${CONSEQUENCE_SEEN_KEY}:${user.value.id}` : null))

  const seen = () => {
    if (import.meta.server || !storageKey.value) return false
    try {
      return window.localStorage.getItem(storageKey.value) === '1'
    } catch {
      return false
    }
  }
  const markSeen = () => {
    if (import.meta.server || !storageKey.value) return
    try {
      window.localStorage.setItem(storageKey.value, '1')
    } catch {
      // Private mode or a full quota: the sentence may simply be said again.
    }
  }
  /** Call when a signature form was just published, from any surface. */
  const notePublished = (formId) => {
    justPublished.value = formId ?? null
  }
  const shouldExplain = ({ formId, tier }) => tier === 'free'
    || (justPublished.value !== null && String(justPublished.value) === String(formId) && !seen())

  return { notePublished, shouldExplain, markSeen }
}

/**
 * Asks before a signature form is published while the balance is low or
 * spent. Never blocks: "publish anyway" always publishes. Resolves to
 * `'publish'` or `'cancel'`.
 */
export function useSignedPublishGuard() {
  // Without a query client (an isolated component) the balance is simply read
  // from the record the caller passes.
  let queryClient = null
  try {
    queryClient = useQueryClient()
  } catch {
    queryClient = null
  }
  const overlay = useOverlay()
  const billingEnabled = useFeatureFlagRef('billing.enabled', false)
  const { matrix } = usePlanMatrix()

  // The balance can be hours old in the cache; ask once more, briefly. A slow
  // or failed answer falls back to what is cached rather than holding up
  // the publish.
  const freshWorkspace = (workspaceId) => {
    if (!workspaceId || !queryClient) return Promise.resolve(null)
    const timeout = new Promise(resolve => setTimeout(() => resolve(null), REFRESH_TIMEOUT_MS))
    const request = queryClient.fetchQuery({
      queryKey: ['workspaces', 'list'],
      queryFn: () => workspaceApi.list(),
      staleTime: 0,
    })
      .then(list => (Array.isArray(list) ? list.find(item => String(item.id) === String(workspaceId)) || null : null))
      .catch(() => null)
    return Promise.race([request, timeout])
  }

  const confirmPublish = ({ form, workspace, surface }) => {
    if (!billingEnabled.value || !collectsSignedDocuments(form)) return Promise.resolve('publish')

    return freshWorkspace(workspace?.id).then((fresh) => {
      const record = fresh || workspace
      const allowance = signedAllowanceFrom(record)
      if (!allowance || allowance.state === 'ok') return 'publish'

      const answered = (choice) => {
        if (choice === 'publish' || choice === 'trial') return 'publish'
        if (choice === 'upgrade' || choice === 'contact') {
          // The form stays as it is; the plan dialog takes over from here.
          try {
            openPlanLimitUpgrade({
              type: 'plan_limit',
              code: 'signed_submissions',
              feature: 'signed_submissions_limit',
              limit: allowance.limit,
              current: allowance.used,
              target_plan: signedAllowanceNextPlan(allowance, {
                matrix: matrix.value,
                currentTier: record?.plan_tier || 'free',
                interval: record?.plan_billing_interval || 'monthly',
              }),
            }, { workspaceId: record?.id ?? null })
          } catch (error) {
            console.error('[signed-allowance] could not open the plan dialog', error)
          }
        }
        return 'cancel'
      }

      // A fresh overlay for every question: one created with `destroyOnClose`
      // is removed from the overlay list when it closes, so reusing it would
      // refuse every later publish on the page. If it cannot even be asked,
      // the question never stands in the way of publishing.
      let opened
      try {
        opened = overlay.create(SignedAllowancePublishDialog, { destroyOnClose: true })
          .open({ form, workspace: record, surface })
      } catch (error) {
        console.error('[signed-allowance] could not ask before publishing', error)
        return 'publish'
      }
      // A dialog that never answered (the page went away) publishes nothing.
      return Promise.resolve(opened).then(answered, () => 'cancel')
    }).catch((error) => {
      console.error('[signed-allowance] balance check failed; publishing as asked', error)
      return 'publish'
    })
  }

  return { confirmPublish }
}

/**
 * The line a publish toast adds, or a warning toast with the next step when
 * the balance is low or spent. For publishes that do not open the dialog
 * first (bulk, and the line after a confirmed publish), and for the actions
 * that put a signature form live without being a publish: a copy of a live
 * form (`action: 'duplicate'`) and a form back from the trash
 * (`action: 'restore'`), which say so first.
 */
export function useSignedAllowanceToasts() {
  const { t, locale } = useI18n()
  const alert = useAlert()
  const amplitude = useAmplitude()

  const announce = ({ payload, workspace, publishedCount = 1, signatureCount = 1, surface, successTitle = null, action = 'publish' }) => {
    const allowance = signedAllowanceFrom(payload)
    if (!allowance) return false
    const tier = workspace?.plan_tier || 'free'
    const isQuotaOwner = workspace?.is_quota_owner === true
    const labels = signedAllowanceLabels(allowance, { t, locale: locale.value, tier, nextPlan: allowance.targetPlan })
    const several = signatureCount > 1 || publishedCount > 1
    // Nobody pressed publish: what the action did to the form comes first.
    const lead = action === 'duplicate'
      ? t('signed_allowance.toast.duplicated_live')
      : action === 'restore'
        ? (several
            ? t('signed_allowance.toast.restored_bulk_live', { count: ltr(formatNumber(signatureCount)) }, signatureCount)
            : t('signed_allowance.toast.restored_live'))
        : null

    amplitude.logEvent('signed_allowance_notice_shown', { surface, state: allowance.state, tier, is_quota_owner: isQuotaOwner })

    if (allowance.state === 'ok') {
      const balance = { remaining: labels.remaining, limit: labels.limit, period: labels.period }
      const line = lead
        ? `${lead} ${t('signed_allowance.toast.balance', balance)}`
        : several
          ? t('signed_allowance.toast.bulk_line', { count: signatureCount, ...balance }, signatureCount)
          : t('signed_allowance.toast.published_line', balance)
      alert.success(labels.trial ? `${line} ${labels.trial.endsOn}` : line, 10000, successTitle ? { title: successTitle } : {})
      return true
    }

    // Low or spent: the same words as the notice on the share page, which
    // count what is left rather than repeat "N of M" with a stray plural.
    const exhausted = allowance.state === 'exhausted'
    const title = exhausted
      ? (labels.date ? t('signed_allowance.toast.exhausted_title', { date: labels.date }) : t('signed_allowance.toast.exhausted_title_undated'))
      : t('signed_allowance.low_title', { count: labels.remaining, period: labels.period }, allowance.remaining)
    const parts = [
      lead ?? (several ? t('signed_allowance.toast.bulk_forms', { count: signatureCount }, signatureCount) : null),
      exhausted
        ? t('signed_allowance.exhausted_body', { limit: labels.limit, period: labels.period })
        : labels.trial
          ? labels.trial.consequence
          : (labels.date ? t('signed_allowance.low_body', { date: labels.date }) : t('signed_allowance.low_body_undated')),
      labels.trial ? (exhausted ? labels.trial.resumes : labels.trial.endsOn) : null,
      isQuotaOwner ? null : t('signed_allowance.ask_owner'),
    ]
    const actions = isQuotaOwner && allowance.targetPlan
      ? [{
          label: allowance.targetPlan === 'enterprise'
            ? t('dashboard.plan_usage.contact_unlimited')
            : t('signed_allowance.upgrade_cta', { plan: labels.plan }),
          // White on the warning toast's own amber is not readable.
          color: 'primary',
          variant: 'solid',
          onClick: () => openPlanLimitUpgrade({
            type: 'plan_limit',
            code: 'signed_submissions',
            feature: 'signed_submissions_limit',
            limit: allowance.limit,
            current: allowance.used,
            target_plan: allowance.targetPlan,
          }, { workspaceId: workspace?.id ?? null }),
        }]
      : []

    alert.warning(parts.filter(Boolean).join(' '), 15000, { title, actions })
    return true
  }

  return { announce }
}
