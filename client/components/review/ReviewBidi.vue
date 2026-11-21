<template>
  <span><template v-for="(part, i) in parts" :key="i"><bdi v-if="part.ltr" dir="ltr">{{ part.text }}</bdi><template v-else>{{ part.text }}</template></template></span>
</template>

<script setup>
/**
 * Hebrew prose that carries IDs, dates, codes or English words: each
 * left-to-right run is isolated so it reads in its own order
 * ("01/MM/YYYY", not "MM/YYYY/01").
 */
import { computed } from 'vue'
import { ltrRuns } from '~/lib/review/format'

const props = defineProps({
  text: { type: [String, Number], default: '' },
})

const parts = computed(() => ltrRuns(props.text))
</script>
