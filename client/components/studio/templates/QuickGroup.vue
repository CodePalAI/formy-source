<template>
  <section
    class="group"
    :class="{ 'is-open': open, 'is-lit': lit }"
    :data-testid="`studio-template-quick-group-${name}`"
    @pointerenter="emit('light', name)"
    @pointerleave="emit('light', null)"
    @focusin="emit('light', name)"
    @focusout="onFocusOut"
  >
    <h3 class="group-heading">
      <button
        :id="`${uid}-toggle`"
        type="button"
        class="group-toggle"
        :aria-expanded="open"
        :aria-controls="`${uid}-body`"
        :data-testid="`studio-template-quick-group-${name}-toggle`"
        @click="emit('update:open', !open)"
      >
        <span class="group-text">
          <span class="group-title">{{ title }}</span>
          <!-- Closed, the group says in one line what it holds now (all of it in the tooltip when cut) -->
          <span v-if="!open && summary" class="group-summary" dir="auto" :title="summary">{{ summary }}</span>
        </span>
        <UIcon name="i-heroicons-chevron-down" class="group-chevron" aria-hidden="true" />
      </button>
    </h3>
    <Transition name="group-body">
      <div v-show="open" :id="`${uid}-body`" class="group-body" role="region" :aria-labelledby="`${uid}-toggle`">
        <slot />
      </div>
    </Transition>
  </section>
</template>

<script setup>
/**
 * One group of the quick builder's panel, in the page's order: its title,
 * and, closed, a line on what it holds now. Pointing at it (or moving into it
 * from the keyboard) lights its place on the page.
 */
import { useId } from 'vue'

defineProps({
  name: { type: String, required: true },
  title: { type: String, required: true },
  summary: { type: String, default: '' },
  open: { type: Boolean, default: false },
  lit: { type: Boolean, default: false },
})

const emit = defineEmits(['update:open', 'light'])

const uid = useId()

function onFocusOut(event) {
  if (!event.currentTarget?.contains(event.relatedTarget)) emit('light', null)
}
</script>

<style scoped>
.group {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  border-radius: var(--radius-xl);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  background: #fff;
  transition: box-shadow 150ms ease;
}

.group.is-lit {
  box-shadow: inset 0 0 0 1px var(--color-brand-300);
}

.group-heading {
  margin: 0;
}

.group-toggle {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.75rem;
  border-radius: var(--radius-xl);
  padding: 0.75rem 0.875rem;
  text-align: start;
  transition: transform 160ms var(--ease-out), background-color 150ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .group-toggle:hover {
    background: var(--color-ink-50);
  }
}

.group-toggle:active {
  transform: scale(0.99);
}

.group-toggle:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: -2px;
}

.group-text {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 0.125rem;
}

.group-title {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--color-ink-900);
}

/* One line, never a word left alone on a second: a longer summary ends in an ellipsis */
.group-summary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-xs);
  line-height: 1.45;
  color: var(--color-ink-600);
}

.group-chevron {
  height: 1rem;
  width: 1rem;
  flex-shrink: 0;
  color: var(--color-ink-500);
  transition: transform 200ms var(--ease-out);
}

.group.is-open .group-chevron {
  transform: rotate(180deg);
}

.group-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 0.25rem 0.875rem 1rem;
}

.group-body-enter-active {
  transition: opacity 180ms var(--ease-out), transform 180ms var(--ease-out);
}

.group-body-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .group,
  .group-toggle,
  .group-chevron,
  .group-body-enter-active {
    transition: none;
  }
}
</style>
