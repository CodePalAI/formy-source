<template>
  <section
    v-if="rendered"
    class="rounded-2xl bg-ink-50 px-4 py-4 ring-1 ring-inset ring-ink-200 sm:px-5"
    :aria-labelledby="headingId"
    data-testid="plan-trial-gate-offer"
  >
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
      <div class="min-w-0 flex-1 text-start">
        <h2 :id="headingId" class="text-sm font-semibold leading-6 text-ink-900 text-pretty">
          {{ copy.title }}
        </h2>
        <p class="mt-0.5 max-w-[65ch] text-sm leading-6 text-ink-600 text-pretty">
          {{ copy.terms }}
        </p>
      </div>
      <UButton
        v-if="visible"
        color="primary"
        variant="outline"
        class="min-h-11 shrink-0 justify-center sm:min-h-9"
        :loading="starting"
        :label="t('dashboard.plan_trial.offer.start')"
        data-testid="plan-trial-gate-start"
        @click="accept"
      />
    </div>
    <p
      v-if="error"
      role="alert"
      class="mt-2 text-start text-sm text-red-700"
      data-testid="plan-trial-gate-error"
    >
      {{ error }}
    </p>
  </section>
</template>

<script setup>
import { trialCoversWall, usePlanTrialOffer } from '~/composables/usePlanTrialOffer'

/**
 * The no-card trial, offered quietly at a plan wall someone ran into.
 *
 * It sits under the paid plans, never above them, and only when starting it
 * would actually open the wall: a Free workspace the person runs, an account
 * that has built a form, and a wall the trial's plan clears.
 */
const props = defineProps({
  scenario: { type: String, default: null },
  plan: { type: String, default: null },
  workspace: { type: Object, default: null },
  surface: { type: String, default: 'plan_gate' },
  formId: { type: [Number, String], default: null },
})

const emit = defineEmits(['accepted'])

const { t } = useI18n()
const {
  available,
  hasForm,
  tier,
  planName,
  days,
  endsAtLabel,
  starting,
  error,
  markShown,
  start,
  confirmHasForm,
} = usePlanTrialOffer()

const headingId = useId()

const formKnown = computed(() => hasForm.value || props.formId !== null)

const wallCovered = computed(() => available.value
  && props.workspace?.is_admin === true
  && props.workspace?.plan_tier === 'free'
  && trialCoversWall({ tier: tier.value, scenario: props.scenario, plan: props.plan }))

const visible = computed(() => wallCovered.value && formKnown.value)

// The words on screen, kept once shown: a refused start (the account changed
// in another tab, say) takes the offer away, and the reason has to appear
// where the person clicked rather than the whole row vanishing.
const shownCopy = ref(null)
const liveCopy = computed(() => ({
  title: t('dashboard.plan_trial.offer.gate_title', { plan: planName.value, count: days.value }, days.value),
  terms: t('dashboard.plan_trial.offer.gate_terms', { date: endsAtLabel.value }),
}))
const copy = computed(() => (visible.value ? liveCopy.value : shownCopy.value) ?? liveCopy.value)
const rendered = computed(() => visible.value || Boolean(shownCopy.value && error.value))

watch(() => wallCovered.value && !formKnown.value, (unsure) => {
  if (unsure && import.meta.client) confirmHasForm()
}, { immediate: true })

watch(visible, (shown) => {
  if (!shown) return
  shownCopy.value = liveCopy.value
  markShown(props.surface, { scenario: props.scenario })
}, { immediate: true })

function accept() {
  start({ surface: props.surface, formId: props.formId, properties: { scenario: props.scenario } })
    .then((response) => {
      if (response) emit('accepted', response)
    })
}
</script>
