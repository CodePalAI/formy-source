<template>
  <template
    v-for="(piece, index) in parts"
    :key="index"
  >
    <bdi
      v-if="piece.keep"
      class="whitespace-nowrap"
    >{{ piece.text }}</bdi>
    <template v-else>{{ piece.text }}</template>
  </template>
</template>

<script setup>
import { computed } from 'vue'
import { splitHebrewPrefixedLatin } from '~/lib/bidi'

/**
 * Text that keeps a hyphenated Hebrew prefix on the line of its Latin word or
 * number ("ב-PDF", "מ-500"), so a stranded "ב-" never ends a line. Each kept
 * run is its own isolate, so in "ל-Slack, Discord" the prefix stays beside
 * Slack instead of joining one left-to-right run that ends at Discord.
 */
const props = defineProps({
  text: { type: String, default: '' },
})

const parts = computed(() => splitHebrewPrefixedLatin(props.text))
</script>
