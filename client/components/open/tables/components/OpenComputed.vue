<template>
  <div
    class="text-sm text-neutral-900"
    :title="display.text"
  >
    <!--
      Only the value is isolated as LTR, as in OpenDate.vue. With `dir` on this
      block the whole cell turned left-to-right, so in a Hebrew table every
      number sat at the cell's far edge, under the next column's header.
      (Kept inside the root: beside it, a dev build renders a fragment.)
    -->
    <span
      :dir="display.dir || undefined"
      v-text="display.text"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { resolveComputedDisplay } from '~/lib/forms/computed/timeDifference.js'

const props = defineProps({
  property: {
    type: Object,
    required: false,
    default: () => ({})
  },
  value: {
    type: [String, Number],
    required: false,
    default: null
  },
  /**
   * The form's authoring language. A worded duration is language-specific, so
   * without it every submissions table renders Hebrew.
   */
  locale: {
    type: String,
    required: false,
    default: undefined
  },
})

// A time-difference submission stores signed seconds; without this the table
// would read `12600`. Number-mode computed fields fall through unchanged.
const display = computed(() => resolveComputedDisplay(props.property, props.value, { locale: props.locale }))
</script>
