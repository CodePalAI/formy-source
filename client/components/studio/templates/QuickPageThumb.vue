<template>
  <!-- A schematic page: the letterhead's layout, the accent and the sections, in a few strokes -->
  <svg :viewBox="crop ? `0 0 60 ${deep ? 32 : 30}` : '0 0 60 84'" class="thumb" aria-hidden="true" focusable="false">
    <rect x="0.5" y="0.5" width="59" height="83" rx="2" fill="#fff" class="thumb-paper" />
    <template v-if="layout === 'centered'">
      <circle cx="30" cy="10" r="4.5" :fill="soft" />
      <rect x="18" y="17" width="24" height="2.6" rx="1.3" fill="#1f2937" />
      <rect x="22" y="21.5" width="16" height="1.6" rx="0.8" fill="#9ca3af" />
    </template>
    <template v-else-if="layout === 'split'">
      <circle cx="11" cy="10" r="4.5" :fill="soft" />
      <rect x="28" y="7" width="24" height="2.6" rx="1.3" fill="#1f2937" />
      <rect x="34" y="11.5" width="18" height="1.6" rx="0.8" fill="#9ca3af" />
    </template>
    <template v-else>
      <circle cx="49" cy="10" r="4.5" :fill="soft" />
      <rect x="18" y="7" width="24" height="2.6" rx="1.3" fill="#1f2937" />
      <rect x="24" y="11.5" width="18" height="1.6" rx="0.8" fill="#9ca3af" />
      <rect v-if="stamps" x="6" y="6" width="9" height="7" rx="1" fill="none" stroke="#9ca3af" stroke-width="0.6" stroke-dasharray="1.4 1" />
    </template>
    <rect x="6" :y="layout === 'centered' ? 26 : 20" width="48" height="0.8" :fill="accent" />
    <g v-for="(top, index) in sectionTops" :key="index">
      <rect v-if="boxes" x="6" :y="top" width="48" height="16" rx="1.5" fill="none" stroke="#d1d5db" stroke-width="0.6" />
      <circle v-if="numbering === 'badge'" cx="50.5" :cy="top + 3.5" r="1.8" :fill="accent" />
      <rect v-else x="49" :y="top + 2.6" width="3" height="1.8" rx="0.6" :fill="accent" />
      <rect x="30" :y="top + 2.6" width="17" height="1.8" rx="0.9" fill="#374151" />
      <rect x="9" :y="top + 7.5" width="42" height="2" rx="1" fill="#e5e7eb" />
      <rect x="21" :y="top + 11" width="30" height="2" rx="1" fill="#e5e7eb" />
    </g>
    <rect x="6" y="76" width="48" height="0.6" :fill="soft" />
    <rect x="36" y="78.5" width="18" height="1.6" rx="0.8" fill="#9ca3af" />
  </svg>
</template>

<script setup>
/** A thumbnail of the page for a layout or a starting style, drawn in the style's own accent. */
import { computed } from 'vue'

const props = defineProps({
  layout: { type: String, default: 'classic' },
  accent: { type: String, default: '#374151' },
  boxes: { type: Boolean, default: false },
  numbering: { type: String, default: 'badge' },
  stamps: { type: Boolean, default: false },
  /** Only the letterhead and the start of the body, larger. */
  crop: { type: Boolean, default: false },
  /** Cropped a little deeper, to a style card's shape (120 / 64). */
  deep: { type: Boolean, default: false },
})

const soft = computed(() => `color-mix(in oklab, ${props.accent} 35%, white)`)
const sectionTops = computed(() => (props.layout === 'centered' ? [31, 51] : [26, 47]))
</script>

<style scoped>
.thumb {
  display: block;
  width: 100%;
  height: auto;
}

.thumb-paper {
  stroke: var(--color-ink-200);
}
</style>
