<template>
  <Transition name="signed-status">
    <!-- Plenty left, and the live form has just started collecting
         signatures: the balance, quietly, and what happens when it runs out. -->
    <div
      v-if="visible && mode === 'line'"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-20 sm:px-4 sm:pb-6"
      data-testid="signed-allowance-editor-line"
    >
      <div
        class="pointer-events-auto flex w-full max-w-xl items-start gap-2.5 rounded-2xl border border-ink-200 bg-white/95 px-3.5 py-2.5 shadow-pop backdrop-blur"
        role="status"
        aria-live="polite"
      >
        <UIcon name="i-heroicons-pencil-square" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-sm leading-5 text-ink-700 text-pretty">
          {{ lineText }}
        </p>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-x-mark"
          class="-my-1 min-h-11 min-w-11 shrink-0 justify-center sm:min-h-9 sm:min-w-9"
          :aria-label="t('common.close')"
          data-testid="signed-allowance-editor-dismiss"
          @click="dismissed = true"
        />
      </div>
    </div>

    <div
      v-else-if="visible"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-20 sm:px-4 sm:pb-6"
      data-testid="signed-allowance-editor-status"
    >
      <div
        class="pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-2xl border bg-white/95 px-3.5 py-2.5 shadow-pop backdrop-blur"
        :class="exhausted ? 'border-red-200' : 'border-amber-200'"
        role="status"
        aria-live="polite"
      >
        <span
          class="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full sm:flex"
          :class="exhausted ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'"
          aria-hidden="true"
        >
          <UIcon :name="exhausted ? 'i-heroicons-pause-circle' : 'i-heroicons-pencil-square'" class="h-4 w-4" />
        </span>

        <p class="min-w-0 flex-1 text-sm leading-5 text-ink-800">
          <span class="block font-semibold">{{ headline }}</span>
          <span v-if="!isQuotaOwner" class="block text-ink-500">{{ t('signed_allowance.ask_owner') }}</span>
        </p>

        <template v-if="isQuotaOwner">
          <UButton
            v-if="showTrial"
            color="primary"
            variant="outline"
            size="sm"
            class="min-h-11 shrink-0 sm:min-h-9"
            :loading="trialBusy"
            :label="t('dashboard.plan_trial.offer.quota_cta', { plan: trial.planName.value })"
            data-testid="signed-allowance-editor-trial"
            @click="startTrial"
          />
          <UButton
            v-else-if="canUpgrade"
            color="primary"
            variant="outline"
            size="sm"
            class="min-h-11 shrink-0 sm:min-h-9"
            :label="upgradeLabel"
            data-testid="signed-allowance-editor-upgrade"
            @click="onUpgrade"
          />
        </template>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-x-mark"
          class="min-h-11 min-w-11 shrink-0 justify-center sm:min-h-9 sm:min-w-9"
          :aria-label="t('common.close')"
          data-testid="signed-allowance-editor-dismiss"
          @click="dismissed = true"
        />
      </div>
    </div>
  </Transition>
</template>

<script setup>
/**
 * A live signature form whose account is low on signed documents, or out of
 * them, said where the author is working on it. It floats like the editor's
 * other notices, so it never moves the surface being edited, waits while
 * another notice holds the spot, and can be closed.
 *
 * With plenty left it stays quiet, except the moment a live form starts
 * collecting signatures (a signature field or a signing flow, saved by
 * autosave): then it says the balance and what happens when it runs out,
 * once, the way the share page does after publishing. Nothing waits for it.
 */
import { useSignedAllowance, useSignedAllowanceConsequence } from '~/composables/useSignedAllowance'

const props = defineProps({
  form: { type: Object, default: null },
  /** Another floating notice is up (the question count); this one waits. */
  suppressed: { type: Boolean, default: false },
  /** The server just reported that this live form started collecting signatures. */
  justCollecting: { type: Boolean, default: false },
})

const { t } = useI18n()
const {
  applies,
  allowance,
  state,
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

const { markSeen } = useSignedAllowanceConsequence()

const dismissed = ref(false)
const dockTaken = useState('editor-bottom-notice', () => false)
const exhausted = computed(() => state.value === 'exhausted')
const mode = computed(() => {
  if (!applies.value || props.form?.visibility !== 'public') return null
  if (state.value === 'low' || state.value === 'exhausted') return 'status'
  return props.justCollecting ? 'line' : null
})
const visible = computed(() => !dismissed.value
  && !dockTaken.value
  && !props.suppressed
  && mode.value !== null)

const lineText = computed(() => {
  if (!labels.value) return ''
  const line = t('signed_allowance.line', {
    remaining: labels.value.remaining,
    limit: labels.value.limit,
    period: labels.value.period,
  })
  if (labels.value.trial) return `${line} ${labels.value.trial.consequence} ${labels.value.trial.endsOn}`
  const consequence = labels.value.date
    ? t('signed_allowance.consequence', { date: labels.value.date })
    : t('signed_allowance.consequence_undated')
  return `${line} ${consequence}`
})

const showTrial = computed(() => trialOffered.value && props.form?.id != null)
const trialBusy = computed(() => Boolean(trial.starting.value))

const headline = computed(() => {
  if (!labels.value) return ''
  if (exhausted.value) {
    return labels.value.date
      ? t('signed_allowance.editor.exhausted', { date: labels.value.date })
      : t('signed_allowance.editor.exhausted_undated')
  }
  return t('signed_allowance.low_title', {
    count: labels.value.remaining,
    period: labels.value.period,
  }, allowance.value.remaining)
})

const upgradeLabel = computed(() => (contactSales.value
  ? t('dashboard.plan_usage.contact_unlimited')
  : t('signed_allowance.upgrade_cta', { plan: labels.value?.plan })))

function onUpgrade() {
  useAmplitude().logEvent('signed_allowance_upgrade_clicked', {
    surface: 'editor',
    state: state.value,
    target_plan: nextPlan.value,
  })
  upgrade()
}

function startTrial() {
  if (trialBusy.value) return
  trial.start({ surface: 'plan_gate', formId: props.form?.id ?? null, properties: { gate: 'signed_allowance' } })
}

watch(visible, (shown) => {
  if (!shown) return
  trackShown('editor')
  // The line said what happens when they run out; the share page need not
  // say it again.
  if (mode.value === 'line') markSeen()
  if (mode.value === 'status' && showTrial.value) trial.markShown('plan_gate', { gate: 'signed_allowance' })
}, { immediate: true })

// Closing the quiet line does not silence the notice that the balance has
// since run low.
watch(mode, (next, previous) => {
  if (next === 'status' && previous === 'line') dismissed.value = false
})
</script>

<style scoped>
.signed-status-enter-active,
.signed-status-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}
.signed-status-enter-from,
.signed-status-leave-to {
  transform: translateY(0.75rem);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .signed-status-enter-active,
  .signed-status-leave-active {
    transition: none;
  }
}
</style>
