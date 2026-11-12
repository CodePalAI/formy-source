<template>
  <div class="flex flex-col gap-4">
    <BackofficeEmailsSectionNav />

    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_templates.title') }}
          <UBadge
            v-if="total !== null"
            color="neutral"
            variant="subtle"
            size="sm"
            class="font-mono"
          >
            {{ total }}
          </UBadge>
        </h2>
        <p class="mt-0.5 text-sm text-neutral-500">
          {{ t('admin.backoffice.email_templates.description') }}
        </p>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          :icon="backIcon"
          to="/admin/emails"
        >
          {{ t('admin.backoffice.email_templates.back_to_log') }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-path"
          :loading="isFetching"
          :aria-label="t('admin.backoffice.list.refresh')"
          data-testid="templates-refresh"
          @click="refetch()"
        />
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          data-testid="templates-new"
          to="/admin/emails/templates/new"
        >
          {{ t('admin.backoffice.email_templates.new') }}
        </UButton>
      </div>
    </div>

    <!--
      Broken-but-live templates are the only thing on this screen that is
      actively costing something, so they get a banner rather than a column.
      An admin who never sorts by status still cannot miss them.
    -->
    <UAlert
      v-if="brokenActive.length"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('admin.backoffice.email_templates.broken_active_title', { count: brokenActive.length })"
      :description="brokenActive.map((row) => row.name).join(' · ')"
      data-testid="templates-broken-banner"
    />

    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="filters.q"
        :dir="fieldDir(filters.q)"
        icon="i-heroicons-magnifying-glass"
        size="sm"
        class="w-full sm:w-64"
        :placeholder="t('admin.backoffice.email_templates.search_placeholder')"
        data-testid="templates-search"
      />
      <USelect
        v-model="filters.status"
        size="sm"
        class="w-40"
        :items="statusOptions"
        data-testid="templates-status"
      />
      <USelect
        v-model="filters.category"
        size="sm"
        class="w-44"
        :items="categoryOptions"
        data-testid="templates-category"
      />
      <UButton
        v-if="isFiltered"
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-heroicons-x-mark"
        @click="reset"
      >
        {{ t('admin.backoffice.list.clear_filters') }}
      </UButton>
    </div>

    <div
      v-if="error"
      class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
    >
      {{ t('admin.backoffice.list.error_title') }}
    </div>

    <div
      v-else-if="isLoading"
      class="space-y-2"
    >
      <USkeleton
        v-for="n in 5"
        :key="n"
        class="h-16 w-full"
      />
    </div>

    <div
      v-else-if="!rows.length"
      class="rounded-lg border border-dashed border-neutral-300 p-10 text-center dark:border-neutral-700"
      data-testid="templates-empty"
    >
      <UIcon
        name="i-heroicons-envelope"
        class="mx-auto size-8 text-neutral-400"
      />
      <p class="mt-2 text-sm text-neutral-500">
        {{ t('admin.backoffice.email_templates.empty') }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
      data-testid="templates-list"
    >
      <li
        v-for="row in rows"
        :key="row.uuid"
        class="bg-white transition-colors hover:bg-neutral-50 dark:bg-neutral-900 dark:hover:bg-neutral-800/60"
      >
        <NuxtLink
          :to="`/admin/emails/templates/${row.uuid}`"
          class="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 sm:flex sm:items-center"
          :data-testid="`template-row-${row.key}`"
        >
          <UIcon
            :name="categoryIcon(row.category)"
            class="size-5 shrink-0 text-neutral-400"
          />

          <div class="min-w-0 sm:flex-1">
            <div class="flex items-center gap-2">
              <span
                class="min-w-0 truncate text-sm font-medium text-neutral-900 dark:text-neutral-100"
                data-testid="email-row-title"
              >
                {{ row.name }}
              </span>
              <UBadge
                v-if="row.is_system"
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ t('admin.backoffice.email_templates.system') }}
              </UBadge>
            </div>
            <p class="truncate font-mono text-xs text-neutral-500">
              {{ row.key }}
            </p>
          </div>

          <div class="hidden min-w-0 flex-1 sm:block">
            <p class="truncate text-xs text-neutral-500">
              {{ row.trigger_label || t('admin.backoffice.email_templates.manual_trigger') }}
            </p>
          </div>

          <!--
            The error count sits next to the status because those two together
            are the whole publish decision: active-with-errors is the state
            that needs an operator, and draft-with-errors is expected.
          -->
          <div class="col-start-2 flex flex-wrap items-center gap-2 sm:contents">
            <UBadge
              v-if="errorCount(row.validation_errors)"
              color="error"
              variant="subtle"
              size="sm"
              :data-testid="`template-errors-${row.key}`"
            >
              {{ t('admin.backoffice.email_templates.error_count', { count: errorCount(row.validation_errors) }) }}
            </UBadge>

            <UBadge
              :color="statusColor(row.status)"
              variant="subtle"
              size="sm"
              :icon="statusIcon(row.status)"
            >
              {{ t(`admin.backoffice.email_templates.status.${row.status}`) }}
            </UBadge>

            <span class="ms-auto shrink-0 text-end text-xs text-neutral-400 sm:ms-0 sm:w-24">
              v{{ row.version }}
            </span>
          </div>
        </NuxtLink>
      </li>
    </ul>

    <div
      v-if="lastPage > 1"
      class="flex justify-center"
    >
      <UPagination
        v-model:page="filters.page"
        :total="total || 0"
        :items-per-page="filters.per_page"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import { useBackofficeEmailTemplates } from '~/composables/query/useBackoffice.js'
import {
  emailCategoryIcon,
  emailTemplateErrorCount,
  emailTemplateStatusColor,
  emailTemplateStatusIcon,
} from '~/lib/backoffice/emails.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
const { backIcon } = useAppDirection()

useChildBreadcrumbs(() => [{ label: t('admin.backoffice.email_templates.title') }])

const { filters, params, isFiltered, reset } = useBackofficeFilters({
  q: '',
  status: 'all',
  category: 'all',
  sort: 'recent',
  page: 1,
  per_page: 25,
})

const { data, isLoading, isFetching, error, refetch } = useBackofficeEmailTemplates(params)

const rows = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? null)
const lastPage = computed(() => data.value?.meta?.last_page || 1)

const brokenActive = computed(() =>
  rows.value.filter((row) => row.status === 'active' && emailTemplateErrorCount(row.validation_errors) > 0),
)

const statusOptions = computed(() => [
  { label: t('admin.backoffice.email_templates.status_all'), value: 'all' },
  ...['draft', 'active', 'archived'].map((value) => ({
    label: t(`admin.backoffice.email_templates.status.${value}`),
    value,
  })),
])

const categoryOptions = computed(() => [
  { label: t('admin.backoffice.email_templates.category_all'), value: 'all' },
  ...['transactional', 'lifecycle', 'marketing', 'operational'].map((value) => ({
    label: t(`admin.backoffice.emails.category_${value}`),
    value,
  })),
])

const statusColor = emailTemplateStatusColor
const statusIcon = emailTemplateStatusIcon
const categoryIcon = emailCategoryIcon
const errorCount = emailTemplateErrorCount
</script>
