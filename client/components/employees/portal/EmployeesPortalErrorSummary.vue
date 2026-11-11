<template>
  <div
    v-if="errors.length"
    ref="root"
    class="error-summary"
    tabindex="-1"
    :aria-labelledby="headingId"
  >
    <h2
      :id="headingId"
      class="error-summary__title"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-16-solid"
        class="size-5 shrink-0"
        aria-hidden="true"
      />
      {{ t('employees.portal.errors.summary', errors.length) }}
    </h2>
    <ul class="error-summary__list">
      <li
        v-for="error in errors"
        :key="error.id"
      >
        <a
          :href="`#${error.id}`"
          class="error-summary__link"
          @click.prevent="focusTarget(error.id)"
        >{{ error.message }}</a>
      </li>
    </ul>
  </div>
</template>

<script setup>
/**
 * The list of what stops a step from being sent, shown above the form after
 * a failed submit and focused, so a screen reader hears it at once. Each line
 * jumps to its field; the field carries the same message inline.
 */
import { nextTick, ref, useId } from 'vue'
import { prefersReducedMotion } from '~/lib/motion/spring'

defineProps({
  errors: { type: Array, default: () => [] },
})

const { t } = useI18n()
const root = ref(null)
const headingId = useId()
const scrollBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth')

function focusTarget(id) {
  const target = document.getElementById(id)
  if (!target) return
  const focusable = target.matches('input, select, textarea, button, [tabindex]')
    ? target
    : target.querySelector('input, select, textarea, button, [tabindex]')
  ;(focusable ?? target).focus({ preventScroll: true })
  target.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
}

function focus() {
  nextTick(() => {
    root.value?.focus({ preventScroll: true })
    root.value?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() })
  })
}

defineExpose({ focus })
</script>

<style scoped>
.error-summary {
  margin-block: 0 20px;
  padding: 14px 16px;
  border: 1.5px solid var(--color-state-danger);
  border-radius: var(--radius-lg);
  background: var(--color-state-danger-surface);
  scroll-margin-block: 16px;
}

.error-summary:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.error-summary__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
}

.error-summary__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.error-summary__link {
  display: inline-flex;
  align-items: center;
  min-block-size: 44px;
  color: var(--color-ink-900);
  font-size: var(--text-base);
  text-decoration: underline;
  text-underline-offset: 3px;
}

@media (forced-colors: active) {
  .error-summary {
    border-color: CanvasText;
  }
}
</style>
