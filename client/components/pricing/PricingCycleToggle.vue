<template>
  <fieldset class="pricing-cycle">
    <legend class="sr-only">
      {{ t('pricing.billing_cycle.legend') }}
    </legend>
    <div
      class="pricing-cycle__track"
      :class="instant && 'is-instant'"
      :data-cycle="modelValue ? 'yearly' : 'monthly'"
    >
      <span
        class="pricing-cycle__thumb"
        aria-hidden="true"
      />
      <label
        v-for="option in options"
        :key="option.key"
        class="pricing-cycle__option"
        :class="option.value === modelValue && 'is-on'"
      >
        <input
          class="sr-only"
          type="radio"
          :name="name"
          :value="option.key"
          :checked="option.value === modelValue"
          :data-testid="`pricing-cycle-${option.key}`"
          @change="emit('update:modelValue', option.value)"
        >
        {{ option.label }}
      </label>
    </div>
    <span
      v-if="savePercent > 0"
      class="pricing-cycle__save text-emerald-700"
    >
      {{ t('pricing.billing_cycle.save_up_to', { percent: savePercent }) }}
    </span>
  </fieldset>
</template>

<script setup>
import { computed, useId } from 'vue'

/**
 * The billing switch over the plan cards: two real radios under one legend,
 * with a white thumb that slides between them. Annual comes first because it
 * is the default and the cheaper cycle; the saving it buys is read from the
 * plan matrix by the caller.
 */
defineProps({
  modelValue: { type: Boolean, required: true },
  /** The largest whole-percent saving any plan gives on annual billing. */
  savePercent: { type: Number, default: 0 },
  /** Set while the keyboard drives the switch: the thumb moves at once. */
  instant: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const name = `pricing-cycle-${useId()}`

const options = computed(() => [
  { key: 'yearly', value: true, label: t('pricing.billing_cycle.yearly') },
  { key: 'monthly', value: false, label: t('pricing.billing_cycle.monthly') },
])
</script>

<style scoped>
.pricing-cycle {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.625rem 0.875rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.pricing-cycle__track {
  position: relative;
  isolation: isolate;
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  padding: 0.25rem;
  border-radius: 9999px;
  background: var(--color-ink-100);
}

.pricing-cycle__thumb {
  position: absolute;
  z-index: -1;
  inset-block: 0.25rem;
  inset-inline-start: 0.25rem;
  width: calc(50% - 0.25rem);
  border-radius: 9999px;
  background: #fff;
  box-shadow:
    0 1px 2px rgb(15 23 42 / 0.08),
    0 2px 8px rgb(15 23 42 / 0.06);
  transition: transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
}

/* The second option sits at the inline end, so the thumb moves toward it:
 * leftward in a right-to-left page, rightward otherwise. */
.pricing-cycle__track[data-cycle='monthly'] .pricing-cycle__thumb {
  transform: translateX(-100%);
}

:where([dir='ltr']) .pricing-cycle__track[data-cycle='monthly'] .pricing-cycle__thumb {
  transform: translateX(100%);
}

.pricing-cycle__track.is-instant .pricing-cycle__thumb {
  transition: none;
}

.pricing-cycle__option {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 6rem;
  height: 2.5rem;
  padding-inline: 1.25rem;
  border-radius: 9999px;
  color: var(--color-ink-600);
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: color 200ms ease;
}

/* The track's own padding belongs to the option above it, so the target is
 * the full 48px of the switch. */
.pricing-cycle__option::after {
  content: '';
  position: absolute;
  inset: -0.25rem 0;
}

.pricing-cycle__option.is-on {
  color: var(--color-ink-950);
}

@media (hover: hover) and (pointer: fine) {
  .pricing-cycle__option:not(.is-on):hover {
    color: var(--color-ink-900);
  }
}

.pricing-cycle__option:has(input:focus-visible) {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.pricing-cycle__save {
  font-size: 0.9375rem;
  font-weight: 600;
}

@media (max-width: 767.98px) {
  .pricing-cycle {
    gap: 0.625rem;
  }

  .pricing-cycle__option {
    min-width: 5.25rem;
    height: 2.375rem;
  }

  .pricing-cycle__save {
    font-size: 0.875rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pricing-cycle__thumb,
  .pricing-cycle__option {
    transition: none;
  }
}
</style>
