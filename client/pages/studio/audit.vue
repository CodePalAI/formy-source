<template>
  <div data-testid="studio-audit">
    <header class="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h1 class="sr-only">{{ t('studio.audit.title') }}</h1>
        <p class="max-w-2xl text-sm leading-6 text-ink-600 text-balance">{{ t('studio.audit.subtitle') }}</p>
      </div>
      <UButton
        v-if="allowed"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-down-tray"
        :loading="exporting"
        :disabled="rangeInvalid"
        :label="t('studio.audit.export')"
        data-testid="studio-audit-export"
        @click="exportCsv"
      />
    </header>

    <div
      v-if="!allowed || forbidden"
      class="flex flex-col items-center rounded-2xl border border-dashed border-ink-300 bg-ink-50/50 px-6 py-12 text-center"
      data-testid="studio-audit-unavailable"
    >
      <UIcon name="i-heroicons-lock-closed" class="h-9 w-9 text-ink-300" aria-hidden="true" />
      <h2 class="mt-3 text-base font-semibold text-ink-900">{{ t('studio.audit.unavailable.title') }}</h2>
      <p class="mt-1 max-w-md text-sm text-ink-600 text-balance">{{ t('studio.audit.unavailable.body') }}</p>
    </div>

    <template v-else>
      <div class="mb-4 flex flex-col gap-2 lg:flex-row lg:items-end">
        <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
          <UFormField :label="t('studio.audit.filters.group')" class="col-span-2 sm:col-span-1">
            <USelect
              :model-value="group ?? ALL"
              :items="groupItems"
              value-key="value"
              class="w-full sm:w-44"
              data-testid="studio-audit-group"
              @update:model-value="group = $event === ALL ? null : $event"
            />
          </UFormField>
          <UFormField :label="t('studio.audit.filters.actor')" class="col-span-2 sm:col-span-1">
            <USelect
              :model-value="actorId ?? ALL"
              :items="actorItems"
              value-key="value"
              class="w-full sm:w-48"
              data-testid="studio-audit-actor"
              @update:model-value="actorId = $event === ALL ? null : $event"
            />
          </UFormField>
          <UFormField :label="t('studio.audit.filters.from')">
            <UInput v-model="from" type="date" dir="ltr" class="w-full sm:w-40" data-testid="studio-audit-from" />
          </UFormField>
          <UFormField :label="t('studio.audit.filters.to')" :error="rangeInvalid ? t('studio.audit.filters.range_invalid') : undefined">
            <UInput v-model="to" type="date" dir="ltr" class="w-full sm:w-40" data-testid="studio-audit-to" />
          </UFormField>
        </div>
        <div class="flex items-center gap-3 lg:ms-auto">
          <UButton
            v-if="filtered"
            color="neutral"
            variant="link"
            icon="i-heroicons-x-mark"
            :label="t('studio.audit.filters.clear')"
            data-testid="studio-audit-clear"
            @click="clearFilters"
          />
          <p v-if="!query.isLoading.value" class="shrink-0 text-sm tabular-nums text-ink-500" aria-live="polite">
            {{ t('studio.audit.total', { count: formatCount(total) }, total) }}
          </p>
        </div>
      </div>

      <UAlert
        class="mb-4"
        icon="i-heroicons-information-circle"
        color="neutral"
        variant="soft"
        :description="t('studio.audit.scope_note')"
      />

      <DashboardErrorState
        v-if="query.isError.value && !rows.length"
        :title="t('studio.audit.load_error')"
        :loading="query.isFetching.value"
        @retry="query.refetch()"
      />

      <div v-else-if="query.isLoading.value" class="flex flex-col gap-2" aria-busy="true">
        <USkeleton v-for="n in 6" :key="n" class="h-16 w-full rounded-xl" />
      </div>

      <div
        v-else-if="!rows.length"
        class="flex flex-col items-center rounded-2xl border border-dashed border-ink-300 bg-ink-50/50 px-6 py-12 text-center"
        data-testid="studio-audit-empty"
      >
        <UIcon name="i-heroicons-clipboard-document-list" class="h-9 w-9 text-ink-300" aria-hidden="true" />
        <h2 class="mt-3 text-base font-semibold text-ink-900">
          {{ filtered ? t('studio.audit.no_results') : t('studio.audit.empty.title') }}
        </h2>
        <p v-if="!filtered" class="mt-1 max-w-md text-sm text-ink-600">{{ t('studio.audit.empty.body') }}</p>
      </div>

      <template v-else>
        <ul
          class="overflow-hidden rounded-2xl border border-ink-200/80 bg-white"
          :class="{ 'opacity-60': query.isPlaceholderData.value }"
          data-testid="studio-audit-rows"
        >
          <li
            v-for="row in rows"
            :key="row.id"
            class="flex items-start gap-3 border-b border-ink-100 px-4 py-3 last:border-b-0 sm:px-5"
            :data-testid="`studio-audit-row-${row.id}`"
          >
            <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-50 text-ink-500 ring-1 ring-inset ring-ink-100">
              <UIcon :name="AUDIT_GROUP_ICONS[row.group] ?? 'i-heroicons-document-text'" class="h-4 w-4" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-sm leading-6 text-ink-900">
                <span class="font-semibold">{{ actionLabel(row.action) }}</span>
                <template v-if="row.target?.label">
                  <span class="text-ink-400" aria-hidden="true"> · </span>
                  <NuxtLink
                    v-if="targetRoute(row)"
                    :to="targetRoute(row)"
                    class="text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
                    dir="auto"
                  >{{ row.target.label }}</NuxtLink>
                  <span v-else dir="auto">{{ row.target.label }}</span>
                </template>
              </p>
              <p v-if="detailLine(row)" class="mt-0.5 text-xs leading-5 text-ink-600" :data-testid="`studio-audit-details-${row.id}`">
                {{ detailLine(row) }}
              </p>
            </div>
            <div class="shrink-0 text-end">
              <p class="text-sm text-ink-700" dir="auto">{{ actorName(row.actor) }}</p>
              <time class="text-xs tabular-nums text-ink-500" :datetime="row.occurred_at">{{ when(row.occurred_at) }}</time>
            </div>
          </li>
        </ul>

        <div v-if="lastPage > 1" class="mt-4 flex justify-center">
          <UPagination v-model:page="page" :total="total" :items-per-page="perPage" :sibling-count="1" show-edges />
        </div>
      </template>
    </template>
  </div>
</template>

<script setup>
/**
 * The studio's audit trail for the workspace's admins, as the contract
 * promises it: who uploaded, downloaded, asked and approved what, with the
 * other changes the studio records. A question appears as asked (where, how
 * long), never by its text, and Formy staff as a role, never by name. The CSV
 * is the same filtered trail, oldest first, for an auditor's spreadsheet.
 */
import { computed, ref, watch } from 'vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import { studioApi } from '~/api/studio'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioAudit } from '~/composables/studio/useStudioAudit'
import { AUDIT_GROUP_ICONS, auditActionKey, auditActorName, auditDay, auditDetails, auditFilename, auditTargetRoute } from '~/lib/studio/audit'
import { count as formatNumberLocal, dateTime } from '~/lib/studio/format'
import { saveBlob } from '~/lib/backoffice/enterprise.js'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const ALL = '__all'

const { t, te, locale } = useI18n()
const { workspace, workspaceId } = useStudioGate()
const { can } = useWorkspaceAbilities()

const allowed = computed(() => Boolean(workspace.value?.is_admin) && can('activity_log'))

const group = ref(null)
const actorId = ref(null)
const from = ref('')
const to = ref('')
const page = ref(1)

const rangeInvalid = computed(() => {
  const start = auditDay(from.value)
  const end = auditDay(to.value)
  return Boolean(start && end && end < start)
})

const filters = computed(() => ({
  group: group.value ?? undefined,
  actor_id: actorId.value ?? undefined,
  from: auditDay(from.value),
  to: auditDay(to.value),
}))

const filtered = computed(() => Object.values(filters.value).some(value => value !== undefined))

watch(filters, () => { page.value = 1 })

const { query, rows, total, lastPage, perPage, groups, actors } = useStudioAudit(
  workspaceId,
  computed(() => ({ ...filters.value, page: page.value })),
  { enabled: computed(() => allowed.value && !rangeInvalid.value) },
)

const forbidden = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode) === 403)

const groupItems = computed(() => [
  { value: ALL, label: t('studio.audit.filters.all_groups') },
  ...groups.value.map(key => ({ value: key, label: t(`studio.audit.groups.${key}`) })),
])

const actorItems = computed(() => [
  { value: ALL, label: t('studio.audit.filters.all_actors') },
  ...actors.value.map(actor => ({ value: actor.id, label: actor.name })),
])

useChildBreadcrumbs(() => [{ label: t('studio.audit.title') }])
useOpnSeoMeta({ title: () => `${t('studio.audit.title')} · ${t('studio.title')}` })

function clearFilters() {
  group.value = null
  actorId.value = null
  from.value = ''
  to.value = ''
}

/** An action this page does not know yet still shows, as its key, rather than vanishing from the trail. */
function actionLabel(action) {
  const key = auditActionKey(action)
  return te(key) ? t(key) : String(action ?? '')
}

function actorName(actor) {
  return auditActorName(actor, t)
}

function targetRoute(row) {
  return auditTargetRoute(row.target, row.action)
}

function detailLine(row) {
  return auditDetails(row.details, row.action, { t, count: formatCount, locale: locale.value }).join(' · ')
}

function when(value) {
  return dateTime(value, locale.value)
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

const exporting = ref(false)

function exportCsv() {
  if (!workspaceId.value || rangeInvalid.value) return
  exporting.value = true
  studioApi.audit.exportCsv(workspaceId.value, { ...filters.value, locale: locale.value })
    .then(blob => saveBlob(blob, auditFilename(t('studio.audit.file_name'))))
    .catch(() => useAlert().error(t('studio.audit.export_failed')))
    .finally(() => { exporting.value = false })
}
</script>
