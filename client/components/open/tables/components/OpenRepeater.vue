<template>
  <div v-if="rows.length > 0" class="min-w-0 text-sm">
    <!--
      The table and the mobile card show a count, not the entries. A group can
      hold twenty allocations; pasted into a table cell that is a wall of text
      that pushes every other column off the screen, and it is unreadable at
      exactly the moment the owner is scanning for one response among many. The
      detail is one click away in the answer reader, which has room for it.
    -->
    <div v-if="!detailed" class="flex flex-wrap items-center gap-1.5">
      <UBadge color="neutral" variant="soft" size="sm">
        {{ countLabel }}
      </UBadge>
      <UBadge v-if="total" color="primary" variant="soft" size="sm">
        <span>{{ total.label || t('forms.repeaterAnswer.total') }}:</span>
        <span dir="ltr" class="ms-1 tabular-nums">{{ total.formatted }}</span>
      </UBadge>
    </div>

    <div v-else class="space-y-2">
      <ol class="space-y-2">
        <li
          v-for="row in rows"
          :key="row.key"
          class="rounded-lg border border-default bg-elevated/40 p-3"
        >
          <p class="mb-1.5 text-xs font-medium text-muted">
            {{ entryHeading(row.position) }}
          </p>
          <dl class="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            <div v-for="cell in row.cells" :key="cell.id" class="min-w-0">
              <dt v-if="cell.label" class="text-xs text-muted">
                {{ cell.label }}
              </dt>
              <dd class="min-w-0 break-words text-sm text-default">
                <span dir="auto">{{ cell.text }}</span>
              </dd>
            </div>
          </dl>
        </li>
      </ol>

      <p v-if="total" class="text-sm font-medium text-highlighted">
        {{ total.label || t('forms.repeaterAnswer.total') }}:
        <span dir="ltr" class="tabular-nums">{{ total.formatted }}</span>
      </p>
    </div>
  </div>
</template>

<script setup>
import {
  repeaterAnswerRows,
  repeaterAnswerTotal,
  repeaterReadFields,
  repeaterReadTotals,
  repeaterSnapshotOf,
} from '~/lib/forms/repeaterAnswer.js'

const props = defineProps({
  value: {
    type: Array,
    required: false,
    default: null,
  },
  // Bound on every cell by the table and the card list; see OpenText.vue.
  property: {
    type: Object,
    required: false,
    default: null,
  },
  // The response being read, for the group definitions pinned to it when it
  // was collected. Without it a March allocation is relabelled by a column
  // renamed in July — on what is, for this feature's users, an accounting
  // record.
  submission: {
    type: Object,
    required: false,
    default: null,
  },
  // The answer reader has room for the entries themselves; the table does not.
  detailed: {
    type: Boolean,
    default: false,
  },
})

const { t, locale } = useI18n()

const snapshot = computed(() => repeaterSnapshotOf(props.submission))
const fields = computed(() => repeaterReadFields(props.property, snapshot.value))
const totals = computed(() => repeaterReadTotals(props.property, snapshot.value))
const rows = computed(() => repeaterAnswerRows(props.value, fields.value, { t, locale: locale.value }))
const total = computed(() => repeaterAnswerTotal(props.value, fields.value, totals.value))

const countLabel = computed(() => (
  rows.value.length === 1
    ? t('forms.repeaterAnswer.count_one')
    : t('forms.repeaterAnswer.count', { count: rows.value.length })
))

const entryHeading = (position) => {
  const name = totals.value.entryLabel

  return name
    ? `${name} ${position}`
    : t('forms.repeaterAnswer.entry', { number: position })
}
</script>
