<template>
  <span :class="wrap ? '[overflow-wrap:anywhere]' : 'whitespace-nowrap'"><span v-if="unit?.before">{{ unit.before }}</span><bdi :dir="formatter?.ltr ? 'ltr' : 'auto'">{{ value }}</bdi><span v-if="unit?.after">{{ unit.after }}</span></span>
</template>

<script setup>
// A summary figure: the number in its own isolate (LTR when it is a bare
// number), with the field's unit beside it in the surrounding direction.
const props = defineProps({
  value: { type: [String, Number], default: '' },
  formatter: { type: Object, default: null },
  // In a narrow table column a very large figure wraps rather than spilling
  // into the next column.
  wrap: { type: Boolean, default: false },
})

const unit = computed(() => (props.value === '–' ? null : props.formatter?.unit ?? null))
</script>
