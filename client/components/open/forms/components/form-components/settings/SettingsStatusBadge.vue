<template>
  <!--
    Reads the current value of a section back to the user in its header, so the
    tab can be scanned without opening every control. Deliberately not a
    UBadge: these are status text, not interactive chips, and they need to sit
    quietly next to a section title rather than compete with it.
  -->
  <span
    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
    :class="toneClass"
  >
    <UIcon
      v-if="icon"
      :name="icon"
      class="h-3 w-3 shrink-0"
      aria-hidden="true"
    />
    {{ label }}
  </span>
</template>

<script setup>
const props = defineProps({
  label: {
    type: String,
    required: true,
  },
  icon: {
    type: String,
    default: '',
  },
  tone: {
    type: String,
    default: 'neutral',
    validator: value => ['neutral', 'active', 'warning'].includes(value),
  },
})

const TONES = {
  neutral: 'bg-ink-100 text-ink-600',
  active: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
}

const toneClass = computed(() => TONES[props.tone] || TONES.neutral)
</script>
