<template>
  <div
    v-if="visible"
    class="ai-free-limits rounded-2xl border px-4 py-3.5 sm:px-5"
    :class="pressing ? 'border-amber-200 bg-amber-50' : 'border-ink-200/80 bg-white/70'"
    :role="pressing ? 'status' : null"
    data-testid="ai-composer-free-limits"
    :data-pressing="pressing ? 'true' : 'false'"
  >
    <p class="flex items-start gap-2 text-sm leading-6" :class="pressing ? 'text-amber-950' : 'text-ink-700'">
      <UIcon
        name="i-heroicons-information-circle"
        class="mt-1 size-4 shrink-0"
        :class="pressing ? 'text-amber-700' : 'text-ink-400'"
        aria-hidden="true"
      />
      <span>
        <span class="font-medium">{{ limitsLine }}</span>
        {{ ' ' }}
        <span v-if="trialAvailable">{{ t('forms.create.ai.free_limits.trial_body', { plan: planName, days }) }}</span>
        <span v-else>{{ t('forms.create.ai.free_limits.plans_body') }}</span>
      </span>
    </p>
    <div class="mt-2.5 flex flex-wrap items-center gap-2 ps-6">
      <UButton
        v-if="trialAvailable"
        :color="pressing ? 'primary' : 'neutral'"
        :variant="pressing ? 'solid' : 'outline'"
        size="sm"
        class="min-h-11 sm:min-h-9"
        :loading="starting"
        :label="t('forms.create.ai.free_limits.trial_cta', { days })"
        data-testid="ai-composer-free-limits-trial"
        @click="startTrial"
      />
      <UButton
        v-else
        color="neutral"
        variant="link"
        size="sm"
        class="min-h-11 px-0 sm:min-h-9"
        :label="t('forms.create.ai.free_limits.plans_cta')"
        data-testid="ai-composer-free-limits-plans"
        @click="openPlans"
      />
    </div>
    <p v-if="error" class="mt-2 ps-6 text-sm text-red-700" role="alert">{{ error }}</p>
  </div>
</template>

<script setup>
/**
 * What Free allows, said before the AI builds, not after.
 *
 * A Free workspace can publish up to its question cap and cannot collect
 * files. Finding that out at publish, after the AI drafted a 40-question form
 * with an upload field, is the worst time to hear it. So the composer says it
 * up front, quietly, and louder when the request plainly asks for files. The
 * 14-day trial is offered right here while the account can take it; started
 * here it covers the form about to be built (surface `ai_create`).
 */
import { usePlanTrialOffer } from '~/composables/usePlanTrialOffer'

const props = defineProps({
  workspace: { type: Object, default: null },
  prompt: { type: String, default: '' },
})

const { t } = useI18n()
const alert = useAlert()
const trial = usePlanTrialOffer()
const { planName, days, starting, error } = trial

const FILE_INTENT = /(העלא|להעלות|לצרף|צירוף|מצורף|קובץ|קבצים|צילום|לצלם|תמונ|מסמכ|upload|attach|file|photo|image)/i

const fieldCap = computed(() => {
  const value = Number(props.workspace?.limits?.fields_per_form)
  return Number.isFinite(value) && value > 0 ? value : null
})
const noFiles = computed(() => props.workspace?.features?.file_upload === false)

// Free never includes uploads; an install with pricing off reports every
// feature on, so the notice stays away there.
const visible = computed(() => props.workspace?.plan_tier === 'free' && noFiles.value)

const pressing = computed(() => noFiles.value && FILE_INTENT.test(props.prompt || ''))

const trialAvailable = computed(() => trial.available.value && days.value > 0)

const limitsLine = computed(() => {
  if (fieldCap.value !== null) return t('forms.create.ai.free_limits.both', { limit: fieldCap.value })
  return t('forms.create.ai.free_limits.files_only')
})

let shown = false
watch(visible, (on) => {
  if (on && trialAvailable.value && !shown) {
    shown = true
    trial.markShown('ai_create')
  }
}, { immediate: true })

const startTrial = () => {
  trial.start({ surface: 'ai_create' }).then((response) => {
    if (response?.message) alert.success(response.message)
  })
}

const openPlans = () => {
  useAppModals().openUserSettings('billing')
}
</script>
