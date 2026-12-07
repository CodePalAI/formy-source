<template>
  <div class="flex flex-col gap-4">
    <BackofficeEmailsSectionNav />

    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_suppressions.title') }}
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
          {{ t('admin.backoffice.email_suppressions.description') }}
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
          data-testid="suppressions-refresh"
          @click="refetch()"
        />
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          data-testid="suppressions-new"
          @click="openCreate"
        >
          {{ t('admin.backoffice.email_suppressions.add') }}
        </UButton>
      </div>
    </div>

    <!--
      Reason counts, as filters rather than decoration. The split between them
      is the operational story: a wall of hard bounces is a data-quality
      problem, and a wall of complaints is a content problem, and they call for
      completely different responses.
    -->
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="tab in reasonTabs"
        :key="tab.value"
        size="xs"
        :color="filters.reason === tab.value ? 'primary' : 'neutral'"
        :variant="filters.reason === tab.value ? 'soft' : 'ghost'"
        :data-testid="`suppressions-reason-${tab.value}`"
        @click="filters.reason = tab.value"
      >
        {{ tab.label }}
        <UBadge
          color="neutral"
          variant="subtle"
          size="sm"
          class="ms-1 font-mono"
        >
          {{ tab.count }}
        </UBadge>
      </UButton>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="filters.q"
        :dir="fieldDir(filters.q)"
        icon="i-heroicons-magnifying-glass"
        size="sm"
        class="w-full sm:w-64"
        :placeholder="t('admin.backoffice.email_suppressions.search_placeholder')"
        data-testid="suppressions-search"
      />
      <USelect
        v-model="scopeFilter"
        size="sm"
        class="w-48"
        :items="scopeOptions"
        :aria-label="t('admin.backoffice.email_suppressions.scope_label')"
        data-testid="suppressions-scope"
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
        class="h-14 w-full"
      />
    </div>

    <div
      v-else-if="!rows.length"
      class="rounded-lg border border-dashed border-neutral-300 p-10 text-center dark:border-neutral-700"
      data-testid="suppressions-empty"
    >
      <UIcon
        name="i-heroicons-shield-check"
        class="mx-auto size-8 text-neutral-400"
      />
      <p class="mt-2 text-sm text-neutral-500">
        {{ t('admin.backoffice.email_suppressions.empty') }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
      data-testid="suppressions-list"
    >
      <li
        v-for="row in rows"
        :key="row.id"
        class="flex flex-wrap items-center gap-3 bg-white px-4 py-3 dark:bg-neutral-900"
        :data-testid="`suppression-row-${row.id}`"
      >
        <UIcon
          :name="reasonIcon(row.reason)"
          class="size-5 shrink-0"
          :class="reasonIconClass(row.reason)"
        />

        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {{ row.email }}
          </p>
          <p
            v-if="row.note"
            class="truncate text-xs text-neutral-500"
          >
            {{ row.note }}
          </p>
        </div>

        <UBadge
          :color="reasonColor(row.reason)"
          variant="subtle"
          size="sm"
        >
          {{ t(`admin.backoffice.email_suppressions.reason.${row.reason}`) }}
        </UBadge>

        <!--
          What it stops, spelled out. "optional" means nothing to somebody
          working a ticket about a missing password reset; "does not block
          transactional" answers them directly.
        -->
        <UBadge
          :color="row.blocks.includes('transactional') ? 'error' : 'neutral'"
          variant="subtle"
          size="sm"
          :data-testid="`suppression-scope-${row.id}`"
        >
          {{ scopeLabel(row) }}
        </UBadge>

        <BackofficeTimeAgo
          :value="row.created_at"
          class="w-28 shrink-0 text-end text-xs text-neutral-400"
        />

        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-trash"
          :loading="removingId === row.id"
          :aria-label="t('admin.backoffice.email_suppressions.remove')"
          :data-testid="`suppression-remove-${row.id}`"
          @click="confirmRemove(row)"
        />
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

    <UModal
      v-model:open="createOpen"
      :title="t('admin.backoffice.email_suppressions.add')"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <UFormField :label="t('admin.backoffice.email_suppressions.email_label')">
            <UInput
              v-model="draft.email"
              type="email"
              dir="ltr"
              autocomplete="off"
              data-testid="suppression-email"
            />
          </UFormField>

          <UFormField
            :label="t('admin.backoffice.email_suppressions.scope_label')"
            :description="t('admin.backoffice.email_suppressions.scope_hint')"
          >
            <USelect
              v-model="draft.scope"
              :items="createScopeOptions"
              data-testid="suppression-scope-select"
            />
          </UFormField>

          <UFormField :label="t('admin.backoffice.email_suppressions.note_label')">
            <UTextarea
              v-model="draft.note"
              :dir="fieldDir(draft.note)"
              :rows="2"
              data-testid="suppression-note"
            />
          </UFormField>

          <p
            v-if="createError"
            class="text-sm text-red-600 dark:text-red-400"
          >
            {{ createError }}
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="createOpen = false"
          >
            {{ t('admin.backoffice.email_suppressions.cancel') }}
          </UButton>
          <UButton
            color="primary"
            :loading="mutations.create.isPending.value"
            :disabled="!draft.email"
            data-testid="suppression-save"
            @click="save"
          >
            {{ t('admin.backoffice.email_suppressions.save') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { useBackofficeEmailSuppressions, useBackofficeEmailSuppressionsSummary, useBackofficeEmailSuppressionMutations } from '~/composables/query/useBackoffice.js'
import { emailSuppressionReasonColor, emailSuppressionReasonIcon } from '~/lib/backoffice/emails.js'
import { fieldDir } from '~/lib/bidi.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
const { backIcon } = useAppDirection()
const alert = useAlert()

useChildBreadcrumbs(() => [{ label: t('admin.backoffice.email_suppressions.title') }])

const REASONS = ['hard_bounce', 'complaint', 'unsubscribe', 'manual', 'invalid']

const { filters, params, isFiltered, reset } = useBackofficeFilters({
  q: '',
  scope: '',
  reason: 'all',
  sort: 'newest',
  page: 1,
  per_page: 25,
})

const scopeFilter = computed({
  get: () => filters.scope || '__any__',
  set: (value) => { filters.scope = value === '__any__' ? '' : value },
})

const suppressionParams = computed(() => {
  const { scope, ...rest } = params.value
  return scope ? { ...rest, scope } : rest
})

const { data, isLoading, isFetching, error, refetch } = useBackofficeEmailSuppressions(suppressionParams)
const { data: summary } = useBackofficeEmailSuppressionsSummary()
const mutations = useBackofficeEmailSuppressionMutations()

const rows = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? null)
const lastPage = computed(() => data.value?.meta?.last_page || 1)

const reasonTabs = computed(() => [
  {
    value: 'all',
    label: t('admin.backoffice.email_suppressions.reason_all'),
    count: summary.value?.total ?? 0,
  },
  ...REASONS.map((value) => ({
    value,
    label: t(`admin.backoffice.email_suppressions.reason.${value}`),
    count: summary.value?.by_reason?.[value] ?? 0,
  })),
])

const scopeOptions = computed(() => [
  { label: t('admin.backoffice.email_suppressions.scope_all'), value: '__any__' },
  ...['all', 'optional'].map((value) => ({
    label: t(`admin.backoffice.email_suppressions.scope.${value}`),
    value,
  })),
])

const createScopeOptions = computed(() =>
  ['optional', 'all'].map((value) => ({
    label: t(`admin.backoffice.email_suppressions.scope.${value}`),
    value,
  })),
)

const createOpen = ref(false)
const createError = ref('')
const removingId = ref(null)
const draft = reactive({ email: '', scope: 'optional', note: '' })

function openCreate() {
  draft.email = ''
  draft.scope = 'optional'
  draft.note = ''
  createError.value = ''
  createOpen.value = true
}

function save() {
  createError.value = ''
  mutations.create
    .mutateAsync({ email: draft.email, scope: draft.scope, note: draft.note || null })
    .then(() => {
      createOpen.value = false
    })
    .catch((err) => {
      createError.value = err?.data?.message || t('admin.backoffice.list.error_title')
    })
}

function confirmRemove(row) {
  // Un-suppressing re-opens sending to an address that bounced, complained or
  // asked to be left alone. That is a deliverability and consent decision, not
  // a row-level tidy-up, so it is spelled out before it happens.
  const question = t('admin.backoffice.email_suppressions.confirm_remove', {
    address: row.email,
  })
  if (!window.confirm(question)) return

  removingId.value = row.id
  mutations.remove
    .mutateAsync(row.id)
    .then(() => alert.success(t('admin.backoffice.email_suppressions.removed')))
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_suppressions.remove_failed')),
    )
    .finally(() => {
      removingId.value = null
    })
}

function scopeLabel(row) {
  return row.blocks.includes('transactional')
    ? t('admin.backoffice.email_suppressions.blocks_everything')
    : t('admin.backoffice.email_suppressions.blocks_optional')
}

const reasonColor = emailSuppressionReasonColor
const reasonIcon = emailSuppressionReasonIcon

function reasonIconClass(reason) {
  return reason === 'hard_bounce' ? 'text-red-500' : 'text-neutral-400'
}
</script>
