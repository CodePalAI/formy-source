<template>
  <UBadge
    v-if="value === true"
    color="primary"
    variant="soft"
    class="mx-auto"
    size="sm"
  >
    {{ $t('common.yes') }}
  </UBadge>
  <UBadge
    v-else-if="value === false"
    color="neutral"
    variant="soft"
    class="mx-auto"
    size="sm"
  >
    {{ $t('common.no') }}
  </UBadge>
</template>

<script setup>
defineProps({
  // Not required: the table renders a cell for every row, and a respondent who
  // skipped an optional checkbox leaves no answer at all. Demanding one warned
  // on each of those rows and described a value this cell already handles by
  // rendering nothing.
  value: {
    type: Boolean,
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
