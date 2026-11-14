<template>
  <a
    v-if="value"
    class="text-sm text-neutral-900 underline decoration-neutral-300"
    dir="auto"
    :href="value"
    target="_blank"
    rel="nofollow"
  >{{ value }}</a>
</template>

<script setup>
defineProps({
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
</script>
