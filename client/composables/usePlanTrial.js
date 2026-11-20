import { computed } from 'vue'
import { formatDateTime } from '~/lib/utils.js'
import { normalizeTier } from '~/lib/billing/plan-matrix'

/** The plan's display name, or the raw tier when the catalogue lacks it. */
export function trialPlanLabel(t, tier) {
  if (!tier) return ''
  const key = `pricing.plans.tiers.${tier}.name`
  const label = t(key)
  return label === key ? tier : label
}

/** The long Hebrew date every trial surface and email uses. */
export function trialDateLabel(value) {
  if (!value) return ''
  return formatDateTime(value, 'he-IL', { year: 'numeric', month: 'long', day: 'numeric' })
}

/**
 * Free's monthly signed-document allowance. The API sends it with every trial
 * payload; the bundled plan matrix only covers a payload from before it did.
 */
export function freeSignedAllowance(...candidates) {
  const known = candidates.find(value => value !== null && value !== undefined && value !== '')
  return Number(known ?? normalizeTier('free').signedLimit ?? 0)
}

/**
 * The no-card plan trial, when the signed-in account is on one.
 *
 * The API reports every dated grant as `user.active_plan_grant`; the trial is
 * the one whose `source` is `trial` (a staff gift says `admin`). Shared so the
 * dashboard banner, the sidebar card and the ending notice name the same plan,
 * days, date and consequence.
 */
export function usePlanTrial() {
  const authStore = useAuthStore()
  const { t } = useI18n()

  const trial = computed(() => {
    const grant = authStore.user?.active_plan_grant
    return grant?.source === 'trial' ? grant : null
  })

  const isTrial = computed(() => Boolean(trial.value))

  const tier = computed(() => trial.value?.tier ?? null)

  const planName = computed(() => trialPlanLabel(t, tier.value))

  const daysLeft = computed(() => Number(trial.value?.days_left ?? 0))

  const endsAtLabel = computed(() => trialDateLabel(trial.value?.ends_at))

  // The last days of the trial, in the same window as the reminder email.
  const endingSoon = computed(() => Boolean(trial.value?.ending_soon))

  // Signed documents and responses during the trial, and the plan that covers
  // that pace. Only sent while the trial is ending.
  const usage = computed(() => trial.value?.usage ?? null)

  const freeSigned = computed(() => freeSignedAllowance(trial.value?.free_signed, usage.value?.free_signed))

  // Whether Free's monthly signing allowance concerns this account. Most
  // trials start at a plan wall, not from a signature form; a payload from
  // before the field said nothing and meant yes.
  const collectsSignatures = computed(() => trial.value?.collects_signatures !== false)

  // Live forms over Free's question cap, counted in the last days only.
  const longForms = computed(() => Number(trial.value?.long_forms ?? 0))
  const freeFields = computed(() => trial.value?.free_fields ?? null)

  // Checkout opens on the plan the trial's use fits, as the emails do, not
  // blindly on the plan being tried.
  const checkoutTier = computed(() => usage.value?.checkout_tier || tier.value)

  const checkoutPlanName = computed(() => trialPlanLabel(t, checkoutTier.value))

  const title = computed(() => (isTrial.value
    ? t('dashboard.plan_trial.title', { plan: planName.value, count: daysLeft.value }, daysLeft.value)
    : ''))

  /**
   * Whether a workspace's plan is this user's trial: one they administer as
   * its account owner, on the trial's tier. A teammate's workspace keeps its
   * own plan and copy, and so does one a co-admin on a trial shares with an
   * owner whose own plan runs it.
   */
  const appliesToWorkspace = (workspace) => Boolean(isTrial.value
    && workspace?.is_admin === true
    && workspace?.is_quota_owner !== false
    && workspace?.plan_tier === tier.value)

  return {
    trial,
    isTrial,
    tier,
    planName,
    daysLeft,
    endsAtLabel,
    endingSoon,
    usage,
    freeSigned,
    collectsSignatures,
    longForms,
    freeFields,
    checkoutTier,
    checkoutPlanName,
    title,
    appliesToWorkspace,
  }
}
