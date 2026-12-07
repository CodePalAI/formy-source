<template>
  <div
    class="space-y-4"
    data-testid="enterprise-responses-panel"
  >
    <UCard>
      <template #header>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.responses.title') }}
            </h3>
            <p class="text-xs text-neutral-500">
              {{ threshold ? t('admin.backoffice.enterprise.responses.description', { threshold: number(threshold, locale) }) : t('admin.backoffice.enterprise.responses.no_threshold') }}
            </p>
          </div>
          <EnterpriseCsvButton
            :columns="csvColumns"
            :rows="months"
            :filename="csvFilename(customer.slug, 'responses')"
            test-id="enterprise-responses-csv"
          />
        </div>
      </template>
      <div
        v-if="isLoading"
        class="space-y-2"
      >
        <USkeleton
          v-for="index in 4"
          :key="index"
          class="h-6 w-full"
        />
      </div>
      <UAlert
        v-else-if="isError"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
      />
      <ul
        v-else
        class="space-y-1.5"
      >
        <li
          v-for="row in months"
          :key="row.month"
          class="grid grid-cols-[6rem_1fr_6rem] items-center gap-3 text-sm"
          :data-testid="`enterprise-responses-${row.month}`"
        >
          <span class="text-neutral-600 dark:text-neutral-400">{{ monthLabel(row.month) }}</span>
          <div class="h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
            <div
              class="h-full rounded-full"
              :class="barClass(row.count)"
              :style="{ width: `${barWidth(row.count)}%` }"
            />
          </div>
          <span class="text-end tabular-nums">{{ number(row.count, locale) }}</span>
        </li>
      </ul>
      <p class="mt-3 text-xs text-neutral-500">
        {{ t('admin.backoffice.enterprise.responses.never_blocked') }}
      </p>
    </UCard>

    <div class="grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.responses.by_workspace') }}
          </h3>
        </template>
        <p
          v-if="!workspaces.length"
          class="text-sm text-neutral-500"
        >
          {{ t('admin.backoffice.enterprise.responses.empty_month') }}
        </p>
        <ul
          v-else
          class="divide-y divide-neutral-100 text-sm dark:divide-neutral-800"
        >
          <li
            v-for="row in workspaces"
            :key="row.workspace_id"
            class="flex justify-between gap-2 py-2"
          >
            <bdi class="truncate">{{ row.name || `#${row.workspace_id}` }}</bdi>
            <span class="tabular-nums">{{ number(row.count, locale) }}</span>
          </li>
        </ul>
      </UCard>
      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.responses.top_forms') }}
          </h3>
        </template>
        <p
          v-if="!forms.length"
          class="text-sm text-neutral-500"
        >
          {{ t('admin.backoffice.enterprise.responses.empty_month') }}
        </p>
        <ul
          v-else
          class="divide-y divide-neutral-100 text-sm dark:divide-neutral-800"
        >
          <li
            v-for="row in forms"
            :key="row.form_id"
            class="flex justify-between gap-2 py-2"
          >
            <NuxtLink
              v-if="row.slug"
              :to="`/admin/forms/${encodeURIComponent(row.slug)}`"
              class="truncate text-primary-700 hover:underline dark:text-primary-300"
            >
              <bdi>{{ row.title || `#${row.form_id}` }}</bdi>
            </NuxtLink>
            <bdi
              v-else
              class="truncate"
            >{{ row.title || `#${row.form_id}` }}</bdi>
            <span class="tabular-nums">{{ number(row.count, locale) }}</span>
          </li>
        </ul>
      </UCard>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEnterpriseResponses } from '~/composables/query/useBackofficeEnterprise.js'
import { number } from '~/lib/backoffice/enterprise.js'
import { csvFilename, responseMonthColumns } from '~/lib/backoffice/enterprise-csv.js'
import EnterpriseCsvButton from './EnterpriseCsvButton.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const { data, isLoading, isError } = useBackofficeEnterpriseResponses(computed(() => props.customer.slug))

const months = computed(() => data.value?.data?.months || [])
const workspaces = computed(() => data.value?.data?.workspaces || [])
const forms = computed(() => data.value?.data?.forms || [])
const threshold = computed(() => data.value?.threshold ?? null)
const csvColumns = computed(() => responseMonthColumns(t, threshold.value))
const scale = computed(() => Math.max(
  ...(threshold.value === null ? [] : [threshold.value]),
  ...months.value.map((row) => row.count),
  1,
))

function barWidth(count) {
  return Math.min(100, Math.round((count * 100) / scale.value))
}

function barClass(count) {
  if (!threshold.value) return 'bg-primary-500'
  if (count >= threshold.value) return 'bg-red-500'
  if (count >= threshold.value * 0.8) return 'bg-amber-500'
  return 'bg-primary-500'
}

function monthLabel(month) {
  const [year, monthIndex] = String(month).split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', { month: 'short', year: 'numeric' })
    .format(new Date(Date.UTC(year, monthIndex - 1, 15)))
}
</script>
