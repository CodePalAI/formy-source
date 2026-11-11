<template>
  <span
    v-if="text !== ''"
    class="batch-fill-value"
    :class="{ 'tabular-nums': measurement }"
    :dir="measurement ? 'ltr' : 'auto'"
    :title="truncate ? text : undefined"
  >{{ text }}</span>
  <span
    v-else-if="placeholder"
    class="text-ink-500"
  >{{ placeholder }}</span>
</template>

<script setup>
import { computed } from 'vue'
import { displayValue, isMeasurement } from '~/lib/batch-fill/display.js'

/**
 * One value as the owner reads it. A number, date, phone or email is set
 * left-to-right and isolated, so it never reorders inside a Hebrew row; words
 * keep their natural direction.
 */
const props = defineProps({
  field: { type: Object, default: null },
  value: { type: [String, Number, Boolean, Array, Object], default: null },
  placeholder: { type: String, default: '' },
  truncate: { type: Boolean, default: false },
})

const { t, locale } = useI18n()

const text = computed(() => displayValue(props.field, props.value, { locale: locale.value, t }))
const measurement = computed(() => isMeasurement(props.field, props.value))
</script>

<style scoped>
.batch-fill-value {
  unicode-bidi: isolate;
}
</style>
