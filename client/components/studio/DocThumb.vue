<template>
  <span
    class="relative block shrink-0 overflow-hidden rounded-[0.3rem] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-ink-200/90"
    :class="sizeClass"
    aria-hidden="true"
  >
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      class="h-full w-full object-cover object-top"
      @error="failed = true"
    >
    <span v-else class="flex h-full w-full items-center justify-center bg-ink-50 text-ink-400">
      <UIcon :name="icon" :class="size === 'lg' ? 'h-8 w-8' : 'h-4 w-4'" />
    </span>
  </span>
</template>

<script setup>
/**
 * A document's first page, drawn as a small sheet of paper.
 *
 * Decorative next to the title that names it, so it is hidden from assistive
 * technology; a missing or broken image falls back to a format glyph rather
 * than a broken-image box.
 */
import { computed, ref, watch } from 'vue'

const props = defineProps({
  src: { type: String, default: null },
  format: { type: String, default: 'pdf' },
  size: { type: String, default: 'sm' },
})

const failed = ref(false)
watch(() => props.src, () => { failed.value = false })

const sizeClass = computed(() => ({
  sm: 'h-12 w-[2.125rem]',
  md: 'h-[4.5rem] w-[3.2rem]',
  lg: 'aspect-[1/1.414] w-full',
}[props.size] ?? 'h-12 w-[2.125rem]'))

const icon = computed(() => (props.format === 'pdf' ? 'i-heroicons-document-text' : 'i-heroicons-document'))
</script>
