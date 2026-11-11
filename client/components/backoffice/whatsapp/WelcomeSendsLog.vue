<template>
  <section
    class="flex flex-col gap-3"
    :aria-labelledby="headingId"
  >
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <h3
          :id="headingId"
          class="flex items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {{ t('admin.backoffice.whatsapp.log.title') }}
          <UBadge
            v-if="total !== null"
            color="neutral"
            variant="subtle"
            size="sm"
            class="font-mono"
          >
            {{ total }}
          </UBadge>
        </h3>
        <p class="max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.whatsapp.log.description') }}
        </p>
      </div>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-arrow-path"
        :loading="isFetching"
        :aria-label="t('admin.backoffice.whatsapp.refresh')"
        data-testid="whatsapp-log-refresh"
        @click="refetch()"
      />
    </div>

    <div class="flex flex-wrap items-end gap-2">
      <UFormField :label="t('admin.backoffice.whatsapp.log.status')">
        <USelect
          v-model="statusFilter"
          size="sm"
          class="w-44"
          :items="statusOptions"
          data-testid="whatsapp-log-status"
        />
      </UFormField>
      <UFormField :label="t('admin.backoffice.whatsapp.log.intent')">
        <USelect
          v-model="intentFilter"
          size="sm"
          class="w-44"
          :items="intentOptions"
          data-testid="whatsapp-log-intent"
        />
      </UFormField>
      <UFormField :label="t('admin.backoffice.whatsapp.log.from')">
        <UInput
          v-model="filters.from"
          type="date"
          size="sm"
          dir="ltr"
        />
      </UFormField>
      <UFormField :label="t('admin.backoffice.whatsapp.log.to')">
        <UInput
          v-model="filters.to"
          type="date"
          size="sm"
          dir="ltr"
        />
      </UFormField>
      <UButton
        v-if="isFiltered"
        size="sm"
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
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      role="alert"
    >
      <span>{{ t('admin.backoffice.whatsapp.log.load_failed') }}</span>
      <UButton
        size="xs"
        color="error"
        variant="outline"
        icon="i-heroicons-arrow-path"
        @click="refetch()"
      >
        {{ t('admin.backoffice.whatsapp.retry') }}
      </UButton>
    </div>

    <div
      v-else-if="isLoading"
      class="space-y-2"
      aria-hidden="true"
    >
      <USkeleton
        v-for="n in 5"
        :key="n"
        class="h-12 w-full"
      />
    </div>

    <div
      v-else-if="!rows.length"
      class="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
      data-testid="whatsapp-log-empty"
    >
      {{ isFiltered ? t('admin.backoffice.whatsapp.log.empty_filtered') : t('admin.backoffice.whatsapp.log.empty') }}
    </div>

    <div
      v-else
      class="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800"
    >
      <table
        class="w-full min-w-[46rem] text-start text-sm"
        data-testid="whatsapp-log"
      >
        <thead class="bg-neutral-50 text-xs text-neutral-600 dark:bg-neutral-800/60 dark:text-neutral-300">
          <tr>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.whatsapp.log.col_time') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.whatsapp.log.col_user') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.whatsapp.log.col_phone') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.whatsapp.log.col_rule') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.whatsapp.log.col_status') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-end font-medium"
            >
              {{ t('admin.backoffice.whatsapp.log.col_attempts') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2"
            >
              <span class="sr-only">{{ t('admin.backoffice.whatsapp.log.col_actions') }}</span>
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-neutral-200 bg-white dark:divide-neutral-800 dark:bg-neutral-900">
          <tr
            v-for="row in rows"
            :key="row.id"
            :data-testid="`whatsapp-log-row-${row.id}`"
          >
            <td class="whitespace-nowrap px-3 py-2 align-top text-neutral-700 dark:text-neutral-200">
              <BackofficeTimeAgo :value="row.sent_at || row.created_at" />
              <span
                v-if="row.status === 'pending' && row.due_at"
                class="block text-xs text-neutral-500 dark:text-neutral-400"
              >{{ t('admin.backoffice.whatsapp.log.due', { time: formatTime(row.due_at) }) }}</span>
            </td>
            <td class="px-3 py-2 align-top">
              <UButton
                v-if="row.user"
                variant="link"
                color="neutral"
                size="sm"
                class="max-w-56 p-0 text-start"
                @click="$emit('open-user', row.user.id)"
              >
                <span class="truncate">{{ row.user.name || row.user.email }}</span>
              </UButton>
              <span
                v-else-if="row.kind === 'test'"
                class="text-neutral-600 dark:text-neutral-300"
              >{{ t('admin.backoffice.whatsapp.log.test_by', { name: row.requested_by?.name || '—' }) }}</span>
              <span
                v-else
                class="text-neutral-500 dark:text-neutral-400"
              >{{ t('admin.backoffice.whatsapp.log.deleted_user') }}</span>
            </td>
            <td
              class="whitespace-nowrap px-3 py-2 align-top font-mono text-neutral-700 dark:text-neutral-200"
              dir="ltr"
            >
              {{ row.recipient_masked }}
            </td>
            <td class="px-3 py-2 align-top text-neutral-700 dark:text-neutral-200">
              <span>{{ t(`admin.backoffice.whatsapp.intent.${row.intent}`) }}</span>
              <span
                v-if="row.template_slug"
                class="block max-w-56 truncate font-mono text-xs text-neutral-500 dark:text-neutral-400"
                dir="ltr"
              >{{ row.template_slug }}</span>
            </td>
            <td class="px-3 py-2 align-top">
              <UBadge
                :color="rowState(row).color"
                variant="subtle"
                size="sm"
              >
                {{ stateLabel(row) }}
              </UBadge>
              <span
                v-if="reasonText(row)"
                class="mt-0.5 block text-xs text-neutral-600 dark:text-neutral-300"
              >{{ reasonText(row) }}</span>
              <template v-if="smsState(row.sms)">
                <UBadge
                  :color="smsState(row.sms).color"
                  variant="subtle"
                  size="sm"
                  icon="i-heroicons-chat-bubble-bottom-center-text"
                  class="mt-1.5"
                  :data-testid="`whatsapp-log-sms-${row.id}`"
                >
                  {{ t(`admin.backoffice.whatsapp.sms.${smsState(row.sms).value}`) }}
                </UBadge>
                <span
                  v-if="smsState(row.sms).reason"
                  class="mt-0.5 block text-xs text-neutral-600 dark:text-neutral-300"
                >{{ t(`admin.backoffice.whatsapp.sms_reason.${smsState(row.sms).reason}`) }}</span>
              </template>
            </td>
            <td class="px-3 py-2 text-end align-top tabular-nums text-neutral-700 dark:text-neutral-200">
              {{ row.attempts }}
            </td>
            <td class="px-3 py-2 text-end align-top">
              <UButton
                v-if="row.retryable && row.kind === 'welcome'"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-path"
                :loading="retryingId === row.id"
                :data-testid="`whatsapp-log-retry-${row.id}`"
                @click="$emit('retry', row)"
              >
                {{ t('admin.backoffice.whatsapp.log.retry') }}
              </UButton>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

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
  </section>
</template>

<script setup>
import { computed, useId } from 'vue'
import { useBackofficeWhatsappWelcomeSends } from '~/composables/query/useBackoffice.js'
import { SEND_STATUSES, WELCOME_INTENTS, rowState, smsState } from '~/lib/backoffice/whatsapp-welcome.js'
import { whatsappWelcomeFailureReason } from '~/lib/messaging/whatsapp-welcome.js'

defineProps({
  retryingId: { type: [Number, null], default: null },
})

defineEmits(['open-user', 'retry'])

const { t } = useI18n()
const headingId = useId()

const { filters, params, isFiltered, reset } = useBackofficeFilters({
  status: 'all',
  intent: 'all',
  from: '',
  to: '',
  page: 1,
  per_page: 25,
})

const { data, error, isLoading, isFetching, refetch } = useBackofficeWhatsappWelcomeSends(params)

const rows = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? null)
const lastPage = computed(() => data.value?.meta?.last_page ?? 1)

const statusFilter = computed({
  get: () => filters.status,
  set: (value) => { filters.status = value; filters.page = 1 },
})
const intentFilter = computed({
  get: () => filters.intent,
  set: (value) => { filters.intent = value; filters.page = 1 },
})

const statusOptions = computed(() => [
  { value: 'all', label: t('admin.backoffice.whatsapp.log.all_statuses') },
  ...[...SEND_STATUSES, 'delivered', 'read'].map((value) => ({
    value,
    label: value === 'delivered' || value === 'read'
      ? t(`admin.backoffice.whatsapp.delivery.${value}`)
      : t(`admin.backoffice.whatsapp.status.${value}`),
  })),
  { value: 'sms', label: t('admin.backoffice.whatsapp.log.with_sms') },
])

const intentOptions = computed(() => [
  { value: 'all', label: t('admin.backoffice.whatsapp.log.all_intents') },
  ...WELCOME_INTENTS.filter((intent) => intent !== 'default')
    .map((value) => ({ value, label: t(`admin.backoffice.whatsapp.intent.${value}`) })),
])

function stateLabel(row) {
  const state = rowState(row)
  return state.kind === 'delivery'
    ? t(`admin.backoffice.whatsapp.delivery.${state.value}`)
    : t(`admin.backoffice.whatsapp.status.${state.value}`)
}

function reasonText(row) {
  const parts = []
  const code = row.delivery?.status === 'failed' ? row.delivery.error_code : row.error_code
  if (row.skip_reason || code) {
    const reason = whatsappWelcomeFailureReason(code, row.skip_reason)
    parts.push(t(`admin.backoffice.whatsapp.reason.${reason}`))
  }
  if (code) parts.push(code)
  return parts.join(' · ')
}

function formatTime(value) {
  return new Date(value).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })
}
</script>
