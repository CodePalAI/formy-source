<template>
  <Transition name="fieldcap">
    <div
      v-if="visible"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-20 sm:px-4 sm:pb-6"
      data-testid="field-cap-status"
    >
      <div
        class="pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-2xl border border-amber-200 bg-white/95 px-3.5 py-2.5 shadow-pop backdrop-blur"
        role="status"
        aria-live="polite"
      >
        <span
          class="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700 sm:flex"
          aria-hidden="true"
        >
          <UIcon name="i-heroicons-list-bullet" class="h-4 w-4" />
        </span>

        <!-- What to do first, with its number; the reason second. Two lines
             on a phone, one on a wider screen, and the number never wraps
             away from its words. -->
        <p class="min-w-0 flex-1 text-sm leading-5 text-ink-800">
          <span class="block font-semibold tabular-nums sm:inline">{{ t('editor.field_cap.status_count', { count: excess }, excess) }}</span>
          <span class="hidden text-ink-400 sm:inline" aria-hidden="true"> · </span>
          <span class="block text-ink-500 sm:inline">{{ t('editor.field_cap.status_remaining') }}</span>
        </p>

        <UButton
          color="primary"
          variant="soft"
          size="sm"
          class="min-h-11 shrink-0 sm:min-h-9"
          :label="t('editor.field_cap.status_action')"
          data-testid="field-cap-status-action"
          @click="emit('explain')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-x-mark"
          class="min-h-11 min-w-11 shrink-0 justify-center sm:min-h-9 sm:min-w-9"
          :aria-label="t('common.close')"
          data-testid="field-cap-status-dismiss"
          @click="dismissed = true"
        />
      </div>
    </div>
  </Transition>
</template>

<script setup>
/**
 * How far a Free draft is over the question cap, kept in view while the
 * author trims it.
 *
 * The draft saves whatever its length, so this is not a warning about losing
 * anything: it counts down as questions are removed and leaves the moment
 * the form fits. It floats, like the other editor notices, so its arrival
 * never moves the surface being edited, and it can be closed; the publish
 * button still explains the cap if it is pressed.
 */
const props = defineProps({
  /** The overage from `fieldLimitOverage()`, or null when the form fits. */
  overage: { type: Object, default: null },
})

const emit = defineEmits(['explain'])

const { t } = useI18n()

const dismissed = ref(false)
// Another floating notice already holds this spot (what a save removed from
// the form); this one waits for it rather than landing on top of it.
const dockTaken = useState('editor-bottom-notice', () => false)
const current = computed(() => Number(props.overage?.current ?? 0))
const limit = computed(() => Number(props.overage?.limit ?? 0))
const excess = computed(() => Math.max(0, current.value - limit.value))
const visible = computed(() => !dismissed.value && !dockTaken.value && excess.value > 0)
</script>

<style scoped>
.fieldcap-enter-active,
.fieldcap-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}
.fieldcap-enter-from,
.fieldcap-leave-to {
  transform: translateY(0.75rem);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .fieldcap-enter-active,
  .fieldcap-leave-active {
    transition: none;
  }
}
</style>
