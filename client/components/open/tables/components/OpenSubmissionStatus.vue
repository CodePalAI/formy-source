<template>
  <UBadge
    :label="displayLabel"
    :color="badgeColor"
    variant="subtle"
    class="mx-auto"
    size="sm"
  />
</template>

<script setup>
const props = defineProps({
  // Part of the shared submission-cell interface (`:property` + `:value`), so
  // the column definition lands on a declared prop instead of falling through
  // onto the badge as `property="[object Object]"`.
  property: {
    required: false,
    default: null,
  },
  value: {
    type: String,
    required: true,
  },
})

const { t } = useI18n()

const isPartial = computed(() => props.value === 'partial')

// The same catalogue the table's status filter reads from. Spelling these out
// in Hebrew here left the badge untranslated for anyone on the English UI,
// beside a filter that was labelled properly.
const displayLabel = computed(() =>
  t(isPartial.value ? 'forms.submissions.status.partial' : 'forms.submissions.status.completed')
)

const badgeColor = computed(() => (isPartial.value ? 'warning' : 'success'))
</script> 