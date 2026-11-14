<template>
  <Transition name="stripnotice">
    <div
      v-if="features.length"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-20 sm:px-4 sm:pb-6"
      data-testid="plan-stripped-features"
    >
      <div
        class="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-2xl border border-ink-200/80 bg-white/95 px-3.5 py-3 shadow-pop backdrop-blur"
        role="status"
        aria-live="polite"
      >
        <span
          class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600"
          aria-hidden="true"
        >
          <UIcon name="i-heroicons-information-circle" class="h-4 w-4" />
        </span>

        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-ink-800" data-testid="plan-stripped-title">{{ title }}</p>
          <p class="mt-0.5 text-xs leading-5 text-ink-500" data-testid="plan-stripped-description">{{ description }}</p>

          <UButton
            color="neutral"
            variant="link"
            size="xs"
            class="mt-1 -ms-2"
            :label="t('plan_limits.toast_action')"
            data-testid="plan-stripped-cta"
            @click="openUpgrade"
          />
        </div>

        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-x-mark"
          class="shrink-0"
          :aria-label="t('plan_limits.dismiss')"
          data-testid="plan-stripped-dismiss"
          @click="dismiss"
        />
      </div>
    </div>
  </Transition>
</template>

<script setup>
/**
 * What this form lost, still lost.
 *
 * `PlanPolicy::coerceProFormFlags()` deletes paid values from the payload
 * before it is stored, and it happens on a *background* autosave — so the save
 * that destroys the custom CSS is one nobody asked for, and by the time the
 * author saves deliberately there is nothing left to strip and nothing to
 * report. The toast on an explicit save covers the author who keeps working;
 * this covers the one who edited, let the timer run and closed the tab.
 *
 * The list is filtered server-side against what the workspace can carry now,
 * so buying the plan back empties it without anything having to be dismissed.
 *
 * It floats rather than sitting in the page flow, and that is the whole point.
 * The form it describes is loaded over the network, so this used to arrive
 * after the editor had already painted, and a warning appearing in the column
 * above it pushed the entire editor down under the author's cursor. Worse, it
 * lands whenever that response does — including in the middle of an unrelated
 * conversation with the assistant, which reads as though the thing you just
 * asked for broke something. Taking it out of the flow means it can arrive
 * whenever it arrives without moving anything the author is looking at.
 *
 * Quiet on purpose, too: nothing here is happening now. It reports a value
 * that was dropped some time ago and offers the plan that carries it. That is
 * news, not an emergency, so it is announced politely rather than asserted,
 * and carries an information mark instead of a warning triangle.
 */
import { openPlanLimitUpgrade, tierRank } from '~/composables/usePlanLimitUpgrade'
import { minimumFamilyForScenario } from '~/lib/plan/feature-gates'
import { useForms } from '~/composables/query/forms/useForms'

const props = defineProps({
  // A snapshot taken when the editor loaded, not the live form: the autosave
  // response carries the record the same save wrote, so reading it live made
  // this appear while the author was typing and made dismissal useless.
  features: { type: Array, required: true },
  formId: { type: [Number, String], required: true },
})

const { t } = useI18n()
const { dismissStrippedFeatures } = useForms()
const dismissMutation = dismissStrippedFeatures()

const dismissed = ref(false)

const features = computed(() => dismissed.value ? [] : (props.features ?? []))

// The editor's other floating notice (a Free draft's question count) sits in
// the same spot, so it waits while this one is up rather than landing on it.
const occupyingDock = useState('editor-bottom-notice', () => false)
watch(() => features.value.length > 0, (visible) => { occupyingDock.value = visible }, { immediate: true })
onBeforeUnmount(() => { occupyingDock.value = false })

const names = computed(() => features.value.map((code) => {
  const key = `plan_limits.strip_features.${code}`
  const label = t(key)

  return label === key ? code : label
}))

const title = computed(() =>
  t('plan_limits.strip_warnings_banner.title', { count: features.value.length }, features.value.length))

const description = computed(() =>
  t('plan_limits.strip_warnings_banner.description', { features: names.value.join(', ') }, features.value.length))

/**
 * The dearest plan of those needed, not the first. The server records them in
 * the order its coercion tables declare, which runs cheapest-first — so a form
 * that lost both its branding and its custom code would otherwise be offered a
 * plan that brings back only the branding.
 */
const openUpgrade = () => openPlanLimitUpgrade(
  { code: dearestCode.value, target_plan: minimumFamilyForScenario(dearestCode.value) },
  { modal_title: title.value, modal_description: description.value },
)

const dearestCode = computed(() => features.value.reduce((dearest, code) => (
  tierRank(minimumFamilyForScenario(code)) > tierRank(minimumFamilyForScenario(dearest)) ? code : dearest
), features.value[0]))

const dismiss = () => {
  // Hidden immediately, cleared in the background: the record is server-side so
  // it settles on every device, but nobody should watch a spinner to close an
  // alert. A failed clear simply means it is still there on the next load.
  dismissed.value = true
  dismissMutation.mutate(props.formId)
}
</script>

<style scoped>
.stripnotice-enter-active,
.stripnotice-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}
.stripnotice-enter-from,
.stripnotice-leave-to {
  transform: translateY(0.75rem);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .stripnotice-enter-active,
  .stripnotice-leave-active {
    transition: none;
  }
}
</style>
