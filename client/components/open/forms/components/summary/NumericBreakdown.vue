<template>
  <!--
    Sized by its own width, not the viewport's: a summary card can be a third
    of a wide screen, and viewport breakpoints there left the label column of
    the table no room at all.
  -->
  <section
    class="@container border-t border-neutral-100 pt-3"
    :aria-labelledby="labelId"
    data-testid="numeric-breakdown"
  >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span
        :id="labelId"
        class="text-sm font-medium text-neutral-700"
      >
        {{ t('forms.stats.summary.breakdown_label') }}
      </span>
      <USelect
        v-model="selected"
        :items="items"
        :aria-labelledby="labelId"
        color="neutral"
        variant="outline"
        class="min-h-11 w-full min-w-0 sm:min-h-9 @sm:w-60"
        data-testid="numeric-breakdown-select"
      />
    </div>

    <div
      v-if="by"
      class="mt-3"
      :aria-busy="isPending ? 'true' : 'false'"
    >
      <div
        v-if="isPending"
        class="space-y-2"
        data-testid="numeric-breakdown-loading"
      >
        <USkeleton
          v-for="row in 3"
          :key="row"
          class="h-9 w-full"
        />
      </div>

      <div
        v-else-if="isError"
        class="flex flex-wrap items-center gap-3"
        data-testid="numeric-breakdown-error"
      >
        <p class="text-sm text-red-700">
          {{ t('forms.stats.summary.breakdown_error') }}
        </p>
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path-20-solid"
          class="press-feedback min-h-11 sm:min-h-0"
          :label="t('forms.stats.summary.breakdown_retry')"
          @click="refetch"
        />
      </div>

      <p
        v-else-if="!breakdown || breakdown.total.count === 0"
        class="text-sm text-neutral-500"
        data-testid="numeric-breakdown-empty"
      >
        {{ t('forms.stats.summary.breakdown_empty') }}
      </p>

      <template v-else>
        <table
          class="w-full table-fixed text-sm"
          data-testid="numeric-breakdown-table"
        >
          <caption class="sr-only">
            {{ t('forms.stats.summary.breakdown_caption', { field: field.name, by: selectedLabel }) }}
          </caption>
          <!-- The group label keeps at least two fifths of a narrow card. -->
          <colgroup>
            <col>
            <col class="w-[38%] @md:w-36">
            <col class="w-[22%] @md:w-20">
            <col
              v-if="showShare"
              class="hidden w-20 @md:table-column"
            >
          </colgroup>
          <thead>
            <tr class="text-xs text-neutral-500">
              <th
                scope="col"
                class="pb-2 text-start font-medium"
              >
                {{ t('forms.stats.summary.breakdown_group') }}
              </th>
              <th
                scope="col"
                class="pb-2 text-end font-medium"
              >
                {{ valueHeading }}
              </th>
              <th
                scope="col"
                class="pb-2 text-end font-medium"
              >
                {{ t('forms.stats.summary.answers_count') }}
              </th>
              <th
                v-if="showShare"
                scope="col"
                class="hidden pb-2 text-end font-medium @md:table-cell"
              >
                {{ t('forms.stats.summary.breakdown_share') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="row.key"
              class="border-t border-neutral-100 align-top"
              :data-testid="`numeric-breakdown-row-${row.kind}`"
            >
              <th
                scope="row"
                class="py-2 pe-3 text-start font-normal"
              >
                <span
                  class="line-clamp-2 break-words"
                  :class="row.kind === 'group' ? 'text-neutral-800' : 'text-neutral-500'"
                  :title="row.label"
                  dir="auto"
                  data-testid="numeric-breakdown-label"
                >{{ row.label }}</span>
                <!-- In a narrow card the share folds under the group, beside its bar. -->
                <span class="mt-1.5 flex items-center gap-2">
                  <span
                    class="block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-neutral-100"
                    aria-hidden="true"
                  >
                    <span
                      class="share-bar block h-full w-full rounded-full bg-neutral-500"
                      :style="{ transform: `scaleX(${row.share / 100})` }"
                    />
                  </span>
                  <span
                    v-if="showShare"
                    class="shrink-0 text-xs text-neutral-500 tabular-nums @md:hidden"
                    data-testid="numeric-breakdown-share-folded"
                  ><span class="sr-only">{{ t('forms.stats.summary.breakdown_share') }}: </span>{{ row.share }}%</span>
                </span>
              </th>
              <td class="py-2 text-end text-neutral-900 tabular-nums">
                <SummaryNumber :value="row.value" :formatter="formatter" wrap />
              </td>
              <td class="py-2 text-end text-neutral-600 tabular-nums">
                {{ row.count }}
              </td>
              <td
                v-if="showShare"
                class="hidden py-2 text-end text-neutral-600 tabular-nums @md:table-cell"
              >
                {{ row.share }}%
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="border-t border-neutral-200">
              <th
                scope="row"
                class="pt-2 text-start font-medium text-neutral-700"
              >
                {{ t('forms.stats.summary.sum') }}
              </th>
              <td class="pt-2 text-end font-medium text-neutral-900 tabular-nums">
                <SummaryNumber :value="totalValue" :formatter="formatter" wrap />
              </td>
              <td class="pt-2 text-end font-medium text-neutral-700 tabular-nums">
                {{ formatCount(breakdown.total.count, locale) }}
              </td>
              <td
                v-if="showShare"
                class="hidden @md:table-cell"
              />
            </tr>
          </tfoot>
        </table>

        <p
          v-if="breakdown.multi_valued"
          class="mt-2 text-xs leading-5 text-neutral-500"
          data-testid="numeric-breakdown-multi-note"
        >
          {{ t('forms.stats.summary.breakdown_multi_note') }}
        </p>
        <p
          v-if="breakdown.is_limited"
          class="mt-1 text-xs leading-5 text-neutral-500"
        >
          {{ t('forms.stats.summary.limited_total', { processed: formatCount(breakdown.processed_submissions, locale), total: formatCount(breakdown.total_submissions, locale) }) }}
        </p>
      </template>
    </div>
  </section>
</template>

<script setup>
import { useLocalStorage } from '@vueuse/core'
import SummaryNumber from './SummaryNumber.vue'
import { useFormSummary } from '~/composables/query/forms/useFormSummary'
import { breakdownGroupLabel, breakdownShare, formatCount } from '~/lib/forms/summary-format'

const NONE = '__none'
const MONTH = '_month'

const props = defineProps({
  field: { type: Object, required: true },
  form: { type: Object, required: true },
  filters: { type: Object, default: () => ({}) },
  scope: { type: Object, default: () => ({}) },
  formatter: { type: Object, required: true },
})

const { t, locale } = useI18n()
const labelId = computed(() => `breakdown-${props.field.id}-label`)

/** Fields a total can be split by; the API refuses the same ones (FormSummaryService). */
const eligible = computed(() => (props.form.properties || []).filter((property) => {
  if (!property?.id || property.id === props.field.id) return false
  switch (property.type) {
    case 'select':
    case 'multi_select':
    case 'checkbox':
    case 'number':
      return true
    case 'date':
      return !property.date_range
    case 'text':
      return !property.multi_lines && !property.secret_input
        && !property.generates_uuid && !property.generates_auto_increment_id
    default:
      return false
  }
}))

const items = computed(() => [
  { label: t('forms.stats.summary.breakdown_none'), value: NONE },
  { label: t('forms.stats.summary.breakdown_month'), value: MONTH },
  ...eligible.value.map(property => ({
    label: property.type === 'date'
      ? t('forms.stats.summary.breakdown_field_month', { name: property.name })
      : property.name,
    value: property.id,
  })),
])

// The split each card last used, per form, in this browser.
const remembered = useLocalStorage(`formy:summary-breakdown:${props.form.id}`, {})
const isOption = value => items.value.some(item => item.value === value)
const selected = computed({
  get: () => {
    const value = remembered.value?.[props.field.id]
    return value && isOption(value) ? value : NONE
  },
  set: (value) => {
    remembered.value = { ...(remembered.value || {}), [props.field.id]: value === NONE ? undefined : value }
  },
})
const by = computed(() => (selected.value === NONE ? null : selected.value))
const selectedLabel = computed(() => items.value.find(item => item.value === selected.value)?.label ?? '')

const { breakdown: breakdownQuery } = useFormSummary()
const { data: breakdown, isPending: pending, isError, refetch } = breakdownQuery(
  computed(() => props.form.workspace_id),
  computed(() => props.form.id),
  computed(() => props.field.id),
  by,
  computed(() => props.filters),
)
const isPending = computed(() => Boolean(by.value) && pending.value)

const showShare = computed(() => props.formatter.kind !== 'measure')
const valueHeading = computed(() => (props.formatter.kind === 'measure'
  ? t('forms.stats.summary.average')
  : t('forms.stats.summary.sum')))

function primary(group) {
  return props.formatter.kind === 'measure' ? group.average : group.sum
}

function shareOf(group) {
  const total = breakdown.value?.total
  if (!total) return 0
  return props.formatter.kind === 'measure'
    ? breakdownShare(group.count, total.count)
    : breakdownShare(group.sum, total.sum)
}

function formatPrimary(group) {
  return props.formatter.kind === 'measure'
    ? props.formatter.average(group.average)
    : props.formatter.total(group.sum)
}

const rows = computed(() => {
  const result = breakdown.value
  if (!result) return []
  const list = (result.groups || []).map(group => ({
    key: `group-${group.key}`,
    kind: 'group',
    label: breakdownGroupLabel(group, result.by_type, t, locale.value),
    value: formatPrimary(group),
    count: formatCount(group.count, locale.value),
    share: shareOf(group),
    sortValue: primary(group),
  }))
  if (result.others) {
    list.push({
      key: 'others',
      kind: 'others',
      label: t('forms.stats.summary.breakdown_others', { count: result.others.groups }, result.others.groups),
      value: formatPrimary(result.others),
      count: formatCount(result.others.count, locale.value),
      share: shareOf(result.others),
    })
  }
  if (result.empty) {
    list.push({
      key: 'empty',
      kind: 'empty',
      label: t('forms.stats.summary.breakdown_empty_group'),
      value: formatPrimary(result.empty),
      count: formatCount(result.empty.count, locale.value),
      share: shareOf(result.empty),
    })
  }
  return list
})

const totalValue = computed(() => (breakdown.value ? formatPrimary(breakdown.value.total) : ''))
</script>

<style scoped>
/* The bar grows from the reading start and only moves when the data does. */
.share-bar {
  transform-origin: left center;
  transition: transform var(--dur) var(--ease-out);
}

.share-bar:dir(rtl) {
  transform-origin: right center;
}

.press-feedback {
  transition: transform var(--dur-fast) var(--ease-out);
}

.press-feedback:active:not(:disabled) {
  transform: scale(0.97);
}
</style>
