<template>
  <section
    ref="root"
    class="policy-card border border-amber-200 bg-amber-50/60"
    :class="[compact ? 'rounded-xl p-2' : 'rounded-2xl p-4 sm:p-5', { 'is-called': called }]"
    aria-labelledby="studio-policy-title"
    data-testid="studio-policy-card"
  >
    <!-- Beside the map, once decided: one line, the choice and the way to change it -->
    <div v-if="collapsed" class="flex items-center gap-2" data-testid="studio-policy-summary">
      <UIcon name="i-heroicons-check-circle" class="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
      <p class="min-w-0 flex-1 truncate text-sm text-ink-900">
        <span class="text-ink-700">{{ t('studio.plan.policy.decided_short') }}</span> <span class="font-medium">{{ chosenLabel }}</span>
      </p>
      <button type="button" class="policy-change" :disabled="disabled" data-testid="studio-policy-change" @click="editing = true">
        {{ t('studio.plan.policy.change') }}
      </button>
    </div>
    <div v-else class="flex items-start gap-3">
      <span v-if="!compact" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-700 ring-1 ring-inset ring-amber-200" aria-hidden="true">
        <UIcon name="i-heroicons-scale" class="h-5 w-5" />
      </span>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <h2 id="studio-policy-title" class="font-semibold text-ink-900" :class="compact ? 'text-sm' : 'text-base'">{{ t('studio.plan.policy.title') }}</h2>
          <UBadge v-if="!explicit && !compact" color="warning" variant="subtle" size="md" icon="i-heroicons-hand-raised" class="gap-1">
            {{ t('studio.plan.policy.required') }}
          </UBadge>
          <span v-if="saving" class="text-xs text-ink-500" role="status">{{ t('studio.plan.saving') }}</span>
        </div>
        <!-- Read before deciding: always whole, wrapped, never cut to a line -->
        <p class="max-w-3xl text-pretty text-ink-800" :class="compact ? 'mt-0.5 text-xs leading-5' : 'mt-1.5 text-sm leading-6'" dir="auto" data-testid="studio-policy-text">{{ text }}</p>

        <div
          class="grid grid-cols-1"
          :class="compact ? 'mt-1.5 gap-1' : 'mt-4 gap-2 sm:grid-cols-3'"
          role="radiogroup"
          :aria-labelledby="'studio-policy-title'"
        >
          <label
            v-for="option in options"
            :key="option.value"
            class="relative flex cursor-pointer items-start gap-2.5 rounded-xl border bg-white t-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500 has-[:focus-visible]:ring-offset-2"
            :class="[value === option.value ? 'border-brand-500 ring-1 ring-brand-500' : 'border-ink-200 hover:border-ink-300', compact ? 'px-2.5 py-1.5 max-sm:py-3' : 'px-3.5 py-3']"
            :data-testid="`studio-policy-${option.value}`"
          >
            <input
              type="radio"
              name="studio-policy"
              :value="option.value"
              :checked="value === option.value"
              :disabled="disabled"
              class="mt-0.5 shrink-0 accent-brand-600"
              @change="choose(option.value)"
            >
            <!-- Each option whole, wrapped; nothing is chosen for the person, the API's default only recommended -->
            <span v-if="compact" class="min-w-0 text-pretty text-sm font-medium leading-5 text-ink-900" dir="auto">
              {{ option.label }}<span v-if="option.value === defaultValue" class="font-normal text-ink-600"> · {{ t('studio.plan.policy.recommended') }}</span>
            </span>
            <span v-else class="min-w-0">
              <span class="block text-sm font-medium text-ink-900">{{ option.label }}</span>
              <span v-if="option.value === defaultValue" class="mt-0.5 block text-xs text-ink-500">{{ t('studio.plan.policy.recommended') }}</span>
            </span>
          </label>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * The decision the plan cannot make by itself: what to do where the
 * organisation's statutory name is the legally correct one — waivers, bank
 * mandates, consents. It leads the plan because it changes what every rename
 * may touch. Nothing is chosen for the person: the safe choice (flag for
 * review) is marked as recommended, and the run waits for theirs.
 */
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
const props = defineProps({
  text: { type: String, required: true },
  options: { type: Array, required: true },
  value: { type: String, default: null },
  defaultValue: { type: String, default: null },
  explicit: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  /** In the library's dock: one column, a lighter frame. */
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])

const { t } = useI18n()
const root = ref(null)

/** Changing a decided choice in the dock: the options again, until the next one is picked. */
const editing = ref(false)
const collapsed = computed(() => props.compact && props.explicit && Boolean(props.value) && !editing.value)
const chosenLabel = computed(() => props.options.find(option => option.value === props.value)?.label ?? '')

function choose(value) {
  editing.value = false
  emit('change', value)
}

/**
 * Called from the dock's "קודם: מה עושים בשם המשפטי": into view, its choice
 * focused, and the card lit for a moment, so the click visibly lands even
 * when the card was already on screen.
 */
const called = ref(false)
let calledTimer = null

function focus() {
  editing.value = true
  nextTick(() => {
    const el = root.value
    if (!el) return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    const input = el.querySelector('input[type="radio"]:checked') ?? el.querySelector('input[type="radio"]')
    input?.focus({ preventScroll: true })
    // Restart the light when it is called again while still lit
    called.value = false
    clearTimeout(calledTimer)
    requestAnimationFrame(() => {
      called.value = true
      calledTimer = setTimeout(() => {
        called.value = false
      }, 1200)
    })
  })
}

onBeforeUnmount(() => clearTimeout(calledTimer))

defineExpose({ focus })
</script>

<style scoped>
/* Called from the dock: a ring that swells once and settles (about a second); still under reduced motion */
.policy-card.is-called {
  box-shadow: 0 0 0 2px var(--color-amber-500);
  animation: policy-called 1000ms cubic-bezier(0.23, 1, 0.32, 1);
}

/* The option that took the focus shows it, whatever the input was */
.policy-card.is-called label:has(input:focus) {
  box-shadow: 0 0 0 2px var(--color-brand-500);
}

@keyframes policy-called {
  0% {
    box-shadow: 0 0 0 0 color-mix(in oklab, var(--color-amber-500) 55%, transparent);
  }

  40% {
    box-shadow: 0 0 0 6px color-mix(in oklab, var(--color-amber-500) 30%, transparent);
  }

  100% {
    box-shadow: 0 0 0 2px var(--color-amber-500);
  }
}

@media (prefers-reduced-motion: reduce) {
  .policy-card.is-called {
    animation: none;
  }
}

.policy-change {
  flex-shrink: 0;
  border-radius: var(--ui-radius);
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-brand-700);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color 150ms ease-out;
}

.policy-change:hover:not(:disabled) {
  text-decoration-color: currentColor;
}

.policy-change:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}
</style>
