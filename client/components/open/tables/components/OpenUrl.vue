<template>
  <a
    v-if="href"
    class="text-sm text-neutral-900 underline decoration-neutral-300"
    dir="auto"
    :href="href"
    target="_blank"
    rel="noopener noreferrer nofollow"
  >{{ href }}</a>
  <span
    v-else-if="text"
    class="text-sm text-neutral-900"
    dir="auto"
  >{{ text }}</span>
</template>

<script setup>
import { computed } from 'vue'
import { externalLinkUrl } from '~/lib/forms/external-link-url.js'

const props = defineProps({
  value: {
    type: String,
    required: false,
    default: null,
  },
  // Bound on every cell by the table and the card list; see OpenText.vue.
  property: {
    type: Object,
    required: false,
    default: null,
  },
})

// A draft is stored without the url rule, and older answers predate it, so the
// value can be anything a respondent sent, "javascript:" included. It is a
// link only when the email of the same answer would be, and then the label is
// the destination itself.
const href = computed(() => externalLinkUrl(props.value))
const text = computed(() => (props.value === null || props.value === undefined ? '' : String(props.value)))
</script>
