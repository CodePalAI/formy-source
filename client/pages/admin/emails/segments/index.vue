<template>
  <div class="flex flex-col gap-4">
    <BackofficeEmailsSectionNav />

    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_segments.title') }}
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
          {{ t('admin.backoffice.email_segments.description') }}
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
          data-testid="segments-refresh"
          @click="refetch()"
        />
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          to="/admin/emails/segments/new"
          data-testid="segments-new"
        >
          {{ t('admin.backoffice.email_segments.add') }}
        </UButton>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="filters.q"
        :dir="fieldDir(filters.q)"
        icon="i-heroicons-magnifying-glass"
        size="sm"
        class="w-full sm:w-64"
        :placeholder="t('admin.backoffice.email_segments.search_placeholder')"
        data-testid="segments-search"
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
        v-for="n in 4"
        :key="n"
        class="h-16 w-full"
      />
    </div>

    <div
      v-else-if="!rows.length"
      class="rounded-lg border border-dashed border-neutral-300 p-10 text-center dark:border-neutral-700"
      data-testid="segments-empty"
    >
      <UIcon
        name="i-heroicons-users"
        class="mx-auto size-8 text-neutral-400"
      />
      <p class="mt-2 text-sm text-neutral-500">
        {{ t('admin.backoffice.email_segments.empty') }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
      data-testid="segments-list"
    >
      <li
        v-for="row in rows"
        :key="row.uuid"
        class="bg-white px-4 py-3 dark:bg-neutral-900"
        :data-testid="`segment-row-${row.uuid}`"
      >
        <div class="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 sm:flex sm:items-center">
          <UIcon
            name="i-heroicons-users"
            class="size-5 shrink-0 text-neutral-400"
          />

          <div class="min-w-0 sm:flex-1">
            <div class="flex items-center gap-2">
              <NuxtLink
                :to="`/admin/emails/segments/${row.uuid}`"
                class="block min-w-0 truncate text-sm font-medium text-neutral-900 hover:underline dark:text-neutral-100"
                :title="row.name"
                data-testid="email-row-title"
              >
                {{ row.name }}
              </NuxtLink>
              <UBadge
                v-if="row.is_system"
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ t('admin.backoffice.email_segments.built_in') }}
              </UBadge>
            </div>
            <p class="truncate text-xs text-neutral-500">
              <span
                class="font-mono"
                dir="ltr"
              >{{ row.key }}</span>
              <span v-if="row.description"> · {{ row.description }}</span>
            </p>
          </div>

          <!--
            The size and when it was taken, together. A cached count with no
            timestamp gets read as current, and a week-old audience size is
            how a campaign goes out to the wrong number of people.
          -->
          <div class="col-start-2 flex min-w-0 flex-wrap items-center gap-3 sm:contents">
            <div class="min-w-0 flex-1 sm:shrink-0 sm:flex-none sm:text-end">
              <p class="font-mono text-sm text-neutral-900 dark:text-neutral-100">
                {{ row.cached_size === null ? '—' : formatNumber(row.cached_size) }}
              </p>
              <p class="text-xs text-neutral-500">
                {{ row.cached_size_at
                  ? t('admin.backoffice.email_segments.size_measured', { time: formatDate(row.cached_size_at) })
                  : t('admin.backoffice.email_segments.size_never') }}
              </p>
            </div>

            <UBadge
              v-if="row.broadcasts_count"
              color="neutral"
              variant="outline"
              size="sm"
            >
              {{ t('admin.backoffice.email_segments.used_by', { count: row.broadcasts_count }) }}
            </UBadge>
            <UButton
              :to="{ path: '/admin/emails/broadcasts/new', query: { segment: row.uuid } }"
              color="neutral"
              variant="outline"
              size="sm"
              class="min-h-11"
              icon="i-heroicons-paper-airplane"
              :aria-label="t('admin.backoffice.email_workbench.email_named_audience', { name: row.name })"
            >{{ t('admin.backoffice.email_workbench.compose') }}</UButton>
          </div>
        </div>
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
import { formatAbsolute } from '~/lib/backoffice/time.js'
import { fieldDir } from '~/lib/bidi.js'
import { useBackofficeEmailSegments } from '~/composables/query/useBackoffice.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const { backIcon } = useAppDirection()

useChildBreadcrumbs(() => [{ label: t('admin.backoffice.email_segments.title') }])

const { filters, params, isFiltered, reset } = useBackofficeFilters({
  q: '',
  page: 1,
  per_page: 25,
})

const { data, isLoading, isFetching, error, refetch } = useBackofficeEmailSegments(params)

const rows = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? data.value?.total ?? null)
const lastPage = computed(() => data.value?.meta?.last_page || data.value?.last_page || 1)

const formatNumber = (value) => new Intl.NumberFormat(locale.value).format(Number(value || 0))

const formatDate = (iso) => formatAbsolute(iso, { locale: locale.value })

useHead({ title: () => t('admin.backoffice.email_segments.title') })
</script>
