<template>
  <div
    class="reticle"
    :class="[`reticle--${tone}`, { 'reticle--lead': lead, 'reticle--active': active, 'reticle--seen': seen, 'reticle--dim': dim, 'reticle--enter': enter }]"
    :style="style"
    :data-finding-id="findingId || undefined"
  >
    <template v-if="!lead">
      <span class="tick tick--tl" />
      <span class="tick tick--tr" />
      <span class="tick tick--bl" />
      <span class="tick tick--br" />
      <span v-if="number" class="tag">{{ number }}</span>
    </template>
  </div>
</template>

<script setup>
/**
 * One mark on a page: a hairline reticle (four corner ticks) around the
 * exact box, with its number tag at the reading-start corner. A lead — an
 * issue a page reading raised that is not yet decided — is a dashed outline
 * with no number. Marks mirror the findings list and are hidden from
 * assistive technology; the list is the source of truth.
 */
import { computed } from 'vue'
import { boxStyle } from '~/lib/review/format'

const props = defineProps({
  bbox: { type: Array, required: true },
  severity: { type: String, default: 'review' },
  number: { type: Number, default: null },
  findingId: { type: String, default: null },
  lead: { type: Boolean, default: false },
  active: { type: Boolean, default: false },
  seen: { type: Boolean, default: false },
  dim: { type: Boolean, default: false },
  enter: { type: Boolean, default: false },
  delay: { type: Number, default: 0 },
})

const tone = computed(() => ({ blocking: 'blocking', note: 'note' }[props.severity] || 'review'))
const style = computed(() => ({ ...boxStyle(props.bbox), '--reticle-delay': `${props.delay}ms` }))
</script>

<style scoped>
.reticle {
  --reticle-color: var(--color-amber-600);
  --tick: clamp(4px, 22%, 10px);
  --stroke: 1.5px;
  --gap: 3px;
  position: absolute;
  color: var(--reticle-color);
  pointer-events: auto;
  transition: opacity 120ms ease-out, background-color 120ms ease-out;
}

.reticle--blocking {
  --reticle-color: var(--color-red-600);
}

/* A note: quiet ink, never a warning colour. */
.reticle--note {
  --reticle-color: var(--color-ink-400);
}

.reticle--note .tag {
  color: var(--color-ink-600);
}

.reticle--note.reticle--seen .tag {
  border-color: var(--color-ink-500);
  background: var(--color-ink-500);
  color: #fff;
}

/* The number is text: amber at the 700 stop keeps it at AA on white; the ticks stay 600. */
.reticle--review .tag {
  color: var(--color-amber-700);
}

.reticle--active {
  --stroke: 2px;
  background-color: color-mix(in srgb, var(--reticle-color) 9%, transparent);
}

.reticle--dim {
  opacity: 0.42;
}

.tick {
  position: absolute;
  width: var(--tick);
  height: var(--tick);
  border-color: currentColor;
  border-style: solid;
  border-width: 0;
}

.tick--tl { top: calc(var(--gap) * -1); left: calc(var(--gap) * -1); border-top-width: var(--stroke); border-left-width: var(--stroke); }
.tick--tr { top: calc(var(--gap) * -1); right: calc(var(--gap) * -1); border-top-width: var(--stroke); border-right-width: var(--stroke); }
.tick--bl { bottom: calc(var(--gap) * -1); left: calc(var(--gap) * -1); border-bottom-width: var(--stroke); border-left-width: var(--stroke); }
.tick--br { bottom: calc(var(--gap) * -1); right: calc(var(--gap) * -1); border-bottom-width: var(--stroke); border-right-width: var(--stroke); }

/* The number sits at the top-right corner: where a Hebrew reader starts. */
.tag {
  position: absolute;
  top: calc(var(--tag-size, 16px) * -0.5 - var(--gap));
  right: calc(var(--tag-size, 16px) * -0.5 - var(--gap));
  display: flex;
  min-width: var(--tag-size, 16px);
  height: var(--tag-size, 16px);
  align-items: center;
  justify-content: center;
  padding: 0 3px;
  border: 1.5px solid currentColor;
  border-radius: 999px;
  background: #fff;
  color: currentColor;
  font-size: calc(var(--tag-size, 16px) * 0.62);
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  box-shadow: var(--shadow-xs);
  transition: background-color 160ms ease-out, color 160ms ease-out;
}

/* Handled: the tag is punched — filled, like a control card. */
.reticle--seen .tag {
  background: var(--reticle-color);
  color: #fff;
}

.reticle--review.reticle--seen .tag {
  border-color: var(--color-amber-700);
  background: var(--color-amber-700);
  color: #fff;
}

.reticle--lead {
  border: 1px dashed currentColor;
  border-radius: var(--radius-sm);
  opacity: 0.75;
}

.reticle--enter {
  animation: reticle-in 220ms cubic-bezier(0.23, 1, 0.32, 1) both;
  animation-delay: var(--reticle-delay, 0ms);
}

@keyframes reticle-in {
  from {
    opacity: 0;
    transform: scale(1.18);
  }
}

@media (prefers-reduced-motion: reduce) {
  .reticle--enter {
    animation: reticle-fade 150ms ease-out both;
  }

  @keyframes reticle-fade {
    from { opacity: 0; }
  }
}
</style>
