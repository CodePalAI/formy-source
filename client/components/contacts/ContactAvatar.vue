<template>
  <span
    class="inline-flex shrink-0 items-center justify-center rounded-full font-medium select-none"
    :class="[sizeClass, toneClass]"
    aria-hidden="true"
  >{{ initials }}</span>
</template>

<script setup>
/**
 * The two-letter stand-in for a person.
 *
 * Colour is derived from the address rather than assigned randomly, so the same
 * contact is the same colour on every screen and every reload. That consistency
 * is the entire point: a stable colour is something the eye learns to scan a
 * long list by, and a colour that changes per render is just noise.
 */
import { computed } from 'vue'

const props = defineProps({
  contact: { type: Object, required: true },
  size: { type: String, default: 'md' },
})

const SIZES = {
  sm: 'size-7 text-[10px]',
  md: 'size-9 text-xs',
  lg: 'size-12 text-base',
}

// Chosen for legible contrast against their own background in both themes,
// rather than generated, so no combination can come out unreadable.
const TONES = [
  'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-200',
  'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200',
  'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-200',
]

const sizeClass = computed(() => SIZES[props.size] ?? SIZES.md)

const initials = computed(() => {
  const source = (props.contact?.name || '').trim()

  if (source) {
    const parts = source.split(/\s+/).filter(Boolean)

    return parts.length > 1
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : parts[0].slice(0, 2).toUpperCase()
  }

  // Falls back to the local part, never the domain: a book full of one company
  // would otherwise be forty identical circles reading "AC".
  return (props.contact?.email || '?').split('@')[0].slice(0, 2).toUpperCase()
})

const toneClass = computed(() => {
  const key = String(props.contact?.email || props.contact?.id || '')

  let hash = 0

  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) % 997
  }

  return TONES[hash % TONES.length]
})
</script>
