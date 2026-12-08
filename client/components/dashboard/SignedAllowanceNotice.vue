<template>
  <!-- Spent: replaces "published and active" on the share page. -->
  <section
    v-if="mode === 'hero'"
    class="relative overflow-hidden rounded-2xl border border-amber-300/70 bg-gradient-to-br from-amber-50 via-amber-50/70 to-white p-4 sm:p-5"
    role="status"
    data-testid="signed-allowance-hero"
  >
    <div class="flex items-start gap-3">
      <UIcon name="i-heroicons-pause-circle" class="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <h2 class="text-sm font-semibold text-amber-950 text-pretty">
          {{ heroTitle }}
        </h2>
        <p class="mt-1 max-w-[65ch] text-sm leading-6 text-amber-900/90 text-pretty">
          {{ heroBody }}
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <template v-if="isQuotaOwner">
            <UButton
              v-if="showTrial"
              color="primary"
              class="min-h-11 justify-center sm:min-h-9"
              :loading="trialBusy"
              :label="t('dashboard.plan_trial.offer.quota_cta', { plan: trial.planName.value })"
              data-testid="signed-allowance-trial"
              @click="startTrial"
            />
            <UButton
              v-if="canUpgrade"
              :color="showTrial ? 'neutral' : 'primary'"
              :variant="showTrial ? 'outline' : 'solid'"
              class="min-h-11 justify-center sm:min-h-9"
              :label="upgradeLabel"
              data-testid="signed-allowance-upgrade"
              @click="onUpgrade"
            />
          </template>
          <p v-else class="text-sm leading-6 text-amber-900" data-testid="signed-allowance-ask-owner">
            {{ t('signed_allowance.ask_owner') }}
            <ULink :to="{ name: 'pricing' }" target="_blank" class="font-medium underline underline-offset-4">
              {{ t('signed_allowance.compare_plans') }}
            </ULink>
          </p>
        </div>
        <p v-if="trialError" role="alert" class="mt-2 text-sm text-red-700">
          {{ trialError }}
        </p>
      </div>
    </div>
  </section>

  <!-- Running low: what is left, what happens when it runs out, and the
       next step. -->
  <section
    v-else-if="mode === 'notice'"
    class="rounded-xl border border-amber-200 bg-amber-50/60 p-4"
    role="status"
    data-testid="signed-allowance-notice"
  >
    <div class="flex items-start gap-3">
      <UIcon name="i-heroicons-pencil-square" class="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold text-ink-900">
          {{ lowTitle }}
        </p>
        <p class="mt-1 max-w-[65ch] text-sm leading-6 text-ink-700 text-pretty">
          {{ lowBody }}
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <template v-if="isQuotaOwner">
            <UButton
              v-if="showTrial"
              color="primary"
              size="sm"
              class="min-h-11 justify-center sm:min-h-9"
              :loading="trialBusy"
              :label="t('dashboard.plan_trial.offer.quota_cta', { plan: trial.planName.value })"
              data-testid="signed-allowance-trial"
              @click="startTrial"
            />
            <UButton
              v-if="canUpgrade"
              :color="showTrial ? 'neutral' : 'primary'"
              :variant="showTrial ? 'outline' : 'solid'"
              size="sm"
              class="min-h-11 justify-center sm:min-h-9"
              :label="upgradeLabel"
              data-testid="signed-allowance-upgrade"
              @click="onUpgrade"
            />
          </template>
          <p v-else class="text-sm leading-6 text-ink-700" data-testid="signed-allowance-ask-owner">
            {{ t('signed_allowance.ask_owner') }}
            <ULink :to="{ name: 'pricing' }" target="_blank" class="font-medium text-brand-700 underline underline-offset-4">
              {{ t('signed_allowance.compare_plans') }}
            </ULink>
          </p>
        </div>
        <p v-if="trialError" role="alert" class="mt-2 text-sm text-red-700">
          {{ trialError }}
        </p>
      </div>
    </div>
  </section>

  <!-- Plenty left: the balance, quietly, and what happens when it runs out. -->
  <p
    v-else-if="mode === 'line'"
    class="flex items-start gap-2 rounded-xl border border-ink-100 bg-white px-4 py-3 text-sm leading-6 text-ink-600"
    data-testid="signed-allowance-line"
  >
    <UIcon name="i-heroicons-pencil-square" class="mt-1 h-4 w-4 flex-shrink-0 text-ink-400" aria-hidden="true" />
    <span>
      {{ lineText }}
      <template v-if="explainConsequence && consequenceText">
        {{ consequenceText }}
      </template>
    </span>
  </p>
</template>

<script setup>
/**
 * The signed-document balance where a signature form is shared or edited.
 *
 * Plenty left: one quiet line (with the consequence of running out on Free,
 * and the first time an account publishes a signature form). Running low: a
 * compact notice with the next step. Used up: the hero that replaces
 * "published and active", because a form nobody can sign is not plainly
 * active. Billing actions are for the quota owner only; anyone else is asked
 * to tell the account owner.
 */
import { useSignedAllowance, useSignedAllowanceConsequence } from '~/composables/useSignedAllowance'

const props = defineProps({
  form: { type: Object, required: true },
  /** `hero` for the spent state on the share page; `auto` elsewhere. */
  variant: { type: String, default: 'auto', validator: value => ['auto', 'hero'].includes(value) },
  /** Where this is shown, for analytics. */
  surface: { type: String, default: 'share_page' },
  /** The trial surface the API records when it is started from here. */
  trialSurface: { type: String, default: 'share_page' },
})

const { t } = useI18n()
const {
  applies,
  allowance,
  state,
  tier,
  isQuotaOwner,
  nextPlan,
  contactSales,
  canUpgrade,
  trialOffered,
  trial,
  labels,
  trackShown,
  upgrade,
} = useSignedAllowance(() => props.form)
const { shouldExplain, markSeen } = useSignedAllowanceConsequence()

const isPublic = computed(() => props.form?.visibility === 'public')
const mode = computed(() => {
  if (!applies.value || !isPublic.value) return null
  if (props.variant === 'hero') return state.value === 'exhausted' ? 'hero' : null
  if (state.value === 'ok') return 'line'
  return 'notice'
})

const showTrial = computed(() => trialOffered.value && mode.value !== 'line')
const trialBusy = computed(() => Boolean(trial.starting.value))
const trialError = computed(() => (showTrial.value ? trial.error.value : ''))
// The page's own trial card and the sidebar card step back while this one
// offers the trial, so the same offer is never made twice on one screen.
trial.trackInline(showTrial)

const upgradeLabel = computed(() => (contactSales.value
  ? t('dashboard.plan_usage.contact_unlimited')
  : t('signed_allowance.upgrade_cta', { plan: labels.value?.plan })))

const heroTitle = computed(() => (labels.value?.date
  ? t('signed_allowance.exhausted_title', { date: labels.value.date })
  : t('signed_allowance.exhausted_title_undated')))
const heroBody = computed(() => {
  if (!labels.value) return ''
  const body = t('signed_allowance.exhausted_body', { limit: labels.value.limit, period: labels.value.period })
  return labels.value.trial ? `${body} ${labels.value.trial.resumes}` : body
})

const lowTitle = computed(() => (labels.value
  ? t('signed_allowance.low_title', { count: labels.value.remaining, period: labels.value.period }, allowance.value.remaining)
  : ''))
const lowBody = computed(() => {
  if (labels.value?.trial) return `${labels.value.trial.consequence} ${labels.value.trial.endsOn}`
  return labels.value?.date
    ? t('signed_allowance.low_body', { date: labels.value.date })
    : t('signed_allowance.low_body_undated')
})

const lineText = computed(() => {
  if (!labels.value) return ''
  const line = t('signed_allowance.line', {
    remaining: labels.value.remaining,
    limit: labels.value.limit,
    period: labels.value.period,
  })
  // During the trial: when it ends and what Free allows after, with the
  // consequence before it so "they" still means the trial's documents.
  if (labels.value.trial) {
    return [line, explainConsequence.value ? labels.value.trial.consequence : null, labels.value.trial.endsOn]
      .filter(Boolean)
      .join(' ')
  }
  // The consequence sentence names the reset date itself; say it once.
  return labels.value.date && !explainConsequence.value
    ? `${line} ${t('signed_allowance.resets_on', { date: labels.value.date })}`
    : line
})
// Decided once, when the line first appears: the first publish of a signature
// form is remembered as soon as it has been explained, and the sentence must
// not vanish from under the reader when that memory is written.
const firstPublishExplained = ref(false)
const explainConsequence = computed(() => mode.value === 'line'
  && (tier.value === 'free' || firstPublishExplained.value))
// During the trial the line says it itself, in its own order.
const consequenceText = computed(() => {
  if (labels.value?.trial) return ''
  return labels.value?.date
    ? t('signed_allowance.consequence', { date: labels.value.date })
    : t('signed_allowance.consequence_undated')
})

function onUpgrade() {
  useAmplitude().logEvent('signed_allowance_upgrade_clicked', {
    surface: props.surface,
    state: state.value,
    target_plan: nextPlan.value,
  })
  upgrade()
}

function startTrial() {
  if (trialBusy.value) return
  trial.start({ surface: props.trialSurface, formId: props.form?.id ?? null, properties: { gate: 'signed_allowance' } })
}

watch(mode, (current, previous) => {
  if (!current) return
  trackShown(props.surface)
  if (current === 'line' && previous !== 'line' && tier.value !== 'free'
    && shouldExplain({ formId: props.form?.id, tier: tier.value })) {
    firstPublishExplained.value = true
    markSeen()
  }
  if (showTrial.value) trial.markShown(props.trialSurface, { gate: 'signed_allowance' })
}, { immediate: true })
</script>
