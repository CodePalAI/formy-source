<template>
  <div
    class="text-sm text-neutral-900 dark:text-neutral-100"
    :title="String(value ?? '')"
  >
    <span
      dir="auto"
      v-text="value"
    />
  </div>
</template>

<script setup>
// Values here are respondent-supplied: Hebrew prose, but also phone numbers,
// IPs, barcodes and emails. `dir="auto"` picks the direction from the first
// strong character, so "+972 50-000-0000" keeps its parts in order instead of
// being reordered by the surrounding RTL cell.
//
// Only the value is isolated, as in OpenComputed.vue. With `dir` on the block,
// a year, an ID or a phone number turned the whole block left-to-right, so in
// a Hebrew answer drawer it sat at the far left while every other answer was
// right-aligned.
defineProps({
  value: {
    type: [String, Number],
    required: false,
    default: null
  },
  // Part of the shared submission-cell interface. Both the table and the card
  // list bind `:property` on every cell; a cell that does not declare it lets
  // the column definition fall through onto the root element, where it
  // stringifies into the DOM as `property="[object Object]"`.
  property: {
    type: Object,
    required: false,
    default: null
  },
})
</script>
