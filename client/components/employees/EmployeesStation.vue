<template>
  <span
    ref="mark"
    class="emp-station"
    :data-state="state"
    :data-size="size"
    :data-current="current ? 'true' : null"
    :data-digits="digits"
    aria-hidden="true"
  >
    <span class="emp-station__number">{{ index }}</span>
    <span
      v-if="badge"
      ref="badgeEl"
      class="emp-station__badge"
      :data-badge="badge"
    >
      <Icon
        v-if="badge === 'check'"
        name="i-heroicons-check-16-solid"
        class="emp-station__glyph"
      />
      <Icon
        v-else-if="badge === 'bang'"
        name="i-heroicons-exclamation-triangle-16-solid"
        class="emp-station__glyph"
      />
    </span>
  </span>
</template>

<script setup>
/**
 * One station of a hire's route: a small rounded square carrying the
 * document's index number (מספר מפתוח). Its state is told by fill and glyph
 * together, never by color alone: dashed for missing, a tint for received,
 * an amber dot for waiting on review, a check for approved, a warning for
 * returned. A state change dips the mark and grows the new glyph in with
 * critically damped springs; with reduced motion only the colors change.
 *
 * Decorative on its own (aria-hidden): the parent names the station.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { createSpring } from '~/lib/motion/spring'

const props = defineProps({
  index: { type: [Number, String], required: true },
  state: { type: String, default: 'missing' },
  size: { type: String, default: 'md' },
  current: { type: Boolean, default: false },
})

const mark = ref(null)
const badgeEl = ref(null)

const digits = computed(() => String(props.index ?? '').length)

const badge = computed(() => ({
  review: 'dot',
  approved: 'check',
  rejected: 'bang',
}[props.state] ?? null))

const paint = (el) => (value) => {
  if (!el()) return
  el().style.transform = Math.abs(value - 1) < 0.002 ? '' : `scale(${value})`
}

// The mark dips and settles on a state change; the badge grows in from
// nothing. Both are critically damped springs that start from whatever is on
// screen, so a second change mid-motion carries on instead of restarting.
const markSpring = createSpring({ value: 1, stiffness: 320, onUpdate: paint(() => mark.value) })
const badgeSpring = createSpring({ value: 1, stiffness: 380, onUpdate: paint(() => badgeEl.value) })

watch(() => props.state, (next, prev) => {
  if (!prev || next === prev || !import.meta.client) return
  markSpring.kick(-7.5)
  const hadBadge = Boolean({ review: 1, approved: 1, rejected: 1 }[prev])
  nextTick(() => {
    if (!badgeEl.value) return
    if (hadBadge) {
      badgeSpring.kick(-9)
    } else {
      badgeSpring.set(0)
      badgeSpring.to(1)
    }
  })
})

onBeforeUnmount(() => {
  markSpring.stop()
  badgeSpring.stop()
})
</script>

<style scoped>
.emp-station {
  --station-size: 30px;
  --station-radius: var(--radius-md);
  --station-font: 11px;
  --station-badge: 12px;
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: var(--station-size);
  block-size: var(--station-size);
  border-radius: var(--station-radius);
  border: 1.5px dashed var(--color-ink-300);
  background: var(--color-surface);
  color: var(--color-ink-500);
  font-size: var(--station-font);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  line-height: 1;
  transition:
    background-color var(--dur) var(--ease-out),
    border-color var(--dur) var(--ease-out),
    color var(--dur) var(--ease-out),
    box-shadow var(--dur) var(--ease-out);
}

.emp-station[data-size='sm'] {
  --station-size: 26px;
  --station-radius: var(--radius-md);
  --station-font: 11px;
  --station-badge: 11px;
}

.emp-station[data-size='lg'] {
  --station-size: 40px;
  --station-radius: var(--radius-lg);
  --station-font: 13px;
  --station-badge: 15px;
}

/* Four- and five-digit numbers widen the mark into a pill rather than
 * shrinking the figures. */
.emp-station[data-digits='4'],
.emp-station[data-digits='5'] {
  inline-size: auto;
  min-inline-size: var(--station-size);
  padding-inline: 5px;
}

.emp-station[data-state='submitted'] {
  border-style: solid;
  border-color: var(--color-brand-300);
  background: var(--color-brand-50);
  color: var(--color-brand-700);
}

.emp-station[data-state='review'] {
  border-style: solid;
  border-color: var(--color-state-review-edge);
  background: var(--color-state-review-surface);
  color: var(--color-state-review-ink);
}

.emp-station[data-state='approved'] {
  border-style: solid;
  border-color: var(--color-state-done);
  background: var(--color-state-done);
  color: #fff;
}

.emp-station[data-state='rejected'] {
  border-style: solid;
  border-color: var(--color-state-danger);
  background: var(--color-state-danger);
  color: #fff;
}

/* The next station: a brand ring around whatever state it is in. Only a
 * missing station also takes the brand edge and number; a returned one keeps
 * its red fill and white number, which brand ink would not read on. */
.emp-station[data-current='true'] {
  box-shadow: 0 0 0 3px var(--color-brand-100);
}

.emp-station[data-current='true'][data-state='missing'] {
  border-style: solid;
  border-color: var(--color-brand-500);
  color: var(--color-brand-700);
}

.emp-station__badge {
  position: absolute;
  inset-block-start: calc(var(--station-badge) * -0.45);
  inset-inline-end: calc(var(--station-badge) * -0.45);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: var(--station-badge);
  block-size: var(--station-badge);
  border-radius: 9999px;
  box-shadow: 0 0 0 2px var(--color-surface);
}

.emp-station__badge[data-badge='dot'] {
  background: var(--color-state-review-ink);
  inline-size: calc(var(--station-badge) * 0.66);
  block-size: calc(var(--station-badge) * 0.66);
}

/* At register size a dot on every station in review reads as noise; the
 * amber fill and the row's status already say it. */
.emp-station[data-size='sm'] .emp-station__badge[data-badge='dot'] {
  display: none;
}

.emp-station__badge[data-badge='check'] {
  background: var(--color-surface);
  color: var(--color-state-done);
}

.emp-station__badge[data-badge='bang'] {
  background: var(--color-surface);
  color: var(--color-state-danger);
}

.emp-station__glyph {
  inline-size: 100%;
  block-size: 100%;
}

@media (prefers-contrast: more) {
  .emp-station {
    border-width: 2px;
    border-color: var(--color-ink-600);
  }

  .emp-station[data-state='submitted'] {
    border-color: var(--color-brand-700);
  }
}
</style>
