<template>
  <div 
    class="text-sm text-neutral-900 dark:text-neutral-100"
    v-html="value"
  />
</template>

<script setup>
defineProps({
  value: {
    type: String,
    required: false,
    default: ''
  },
  // Bound on every cell by the table and the card list; see OpenText.vue.
  property: {
    type: Object,
    required: false,
    default: null
  },
})
</script>

