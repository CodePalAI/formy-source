<template>
  <SigningSection
    id="requests"
    :title="label('requests.title')"
    :description="label('requests.description')"
    data-testid="signing-requests"
  >
    <form
      class="flex flex-wrap items-start gap-3"
      @submit.prevent="applyFilters"
    >
      <UFormField
        :label="label('requests.status')"
        class="w-full sm:w-56"
      >
        <USelect
          v-model="filters.status"
          :items="statusOptions"
          class="w-full"
        />
      </UFormField>
      <UFormField
        :label="label('requests.workspace')"
        :help="label('requests.workspace_help')"
        class="w-full sm:w-48"
      >
        <UInput
          v-model="filters.workspace_id"
          dir="ltr"
          inputmode="numeric"
          class="w-full"
        />
      </UFormField>
      <div class="flex gap-2 sm:pt-6">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-funnel"
          :loading="loading"
          @click="applyFilters"
        >
          {{ label('requests.apply') }}
        </UButton>
        <UButton
          v-if="isFiltered"
          color="neutral"
          variant="ghost"
          @click="clearFilters"
        >
          {{ label('requests.clear_filters') }}
        </UButton>
      </div>
    </form>

    <SigningTable
      :columns="columns"
      :rows="rows"
      :caption="label('requests.title')"
      :empty-text="appliedFiltered ? label('requests.empty_filtered') : label('requests.empty')"
      :is-expanded="row => expanded === row.id"
      :row-class="row => row.status === 'attention_required' ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''"
      min-width="min-w-[46rem]"
    >
      <template #id="{ row }">
        <span
          class="font-mono text-xs"
          dir="ltr"
          :title="row.id"
        >{{ shortId(row.id) }}</span>
      </template>
      <template #workspace_id="{ row }">
        <span
          class="font-mono text-xs"
          dir="ltr"
        >{{ row.workspace_id ?? '' }}</span>
      </template>
      <template #status="{ row }">
        <UBadge
          :color="statusColor(row.status)"
          variant="subtle"
          size="sm"
        >
          {{ enumLabel('request_status', row.status) }}
        </UBadge>
      </template>
      <template #attempts="{ row }">
        <span
          class="tabular-nums"
          dir="ltr"
        >{{ row.attempts ?? 0 }}</span>
      </template>
      <template #updated_at="{ row }">
        <span
          v-if="row.updated_at"
          class="whitespace-nowrap text-neutral-600 dark:text-neutral-400"
          :title="absolute(row.updated_at)"
        >{{ relative(row.updated_at, now) }}</span>
      </template>
      <template #actions="{ row }">
        <div class="flex flex-wrap justify-end gap-1.5">
          <UButton
            v-if="row.status === 'attention_required'"
            size="xs"
            color="primary"
            variant="soft"
            icon="i-heroicons-arrow-path"
            :loading="pending"
            @click="retry(row)"
          >
            {{ label('requests.retry') }}
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            :trailing-icon="expanded === row.id ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
            :aria-expanded="expanded === row.id ? 'true' : 'false'"
            @click="toggle(row)"
          >
            {{ expanded === row.id ? label('requests.hide_details') : label('requests.details') }}
          </UButton>
        </div>
      </template>
      <template #row-detail="{ row }">
        <p
          v-if="details[row.id] === 'loading'"
          class="text-sm text-neutral-500"
          role="status"
        >
          {{ label('requests.detail_loading') }}
        </p>
        <p
          v-else-if="details[row.id] === 'failed'"
          class="text-sm text-red-700 dark:text-red-400"
          role="alert"
        >
          {{ label('requests.detail_failed') }}
        </p>
        <div
          v-else-if="details[row.id]"
          class="grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]"
        >
          <dl class="space-y-2 text-sm">
            <div
              v-for="item in detailFacts(row, details[row.id])"
              :key="item.key"
            >
              <dt class="text-xs text-neutral-500">
                {{ item.label }}
              </dt>
              <dd class="break-words text-neutral-900 dark:text-neutral-100">
                <span
                  :class="item.ltr ? 'font-mono text-xs' : ''"
                  :dir="item.ltr ? 'ltr' : undefined"
                >{{ item.value }}</span>
              </dd>
            </div>
          </dl>
          <div>
            <h3 class="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              {{ label('requests.timeline') }}
            </h3>
            <ol
              v-if="details[row.id].timeline?.length"
              class="mt-2 space-y-2 border-s border-neutral-200 ps-4 dark:border-neutral-800"
            >
              <li
                v-for="(event, index) in details[row.id].timeline"
                :key="index"
                class="relative text-sm"
              >
                <span
                  class="absolute -start-[1.3rem] top-1.5 size-2 rounded-full"
                  :class="event.event === 'attention_required' ? 'bg-amber-500' : 'bg-neutral-400'"
                  aria-hidden="true"
                />
                <p class="text-neutral-900 dark:text-neutral-100">
                  {{ eventLabel(event.event) }}
                </p>
                <p class="text-xs text-neutral-500">
                  {{ absolute(event.at) }}
                </p>
              </li>
            </ol>
            <p
              v-else
              class="mt-2 text-sm text-neutral-500"
            >
              {{ label('requests.timeline_empty') }}
            </p>
          </div>
        </div>
      </template>
    </SigningTable>

    <div
      v-if="lastPage > 1 || total > 0"
      class="flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-600 dark:text-neutral-400"
    >
      <p>{{ t('admin.signing_service.requests.total', { count: total }, total) }}</p>
      <div
        v-if="lastPage > 1"
        class="flex items-center gap-2"
      >
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-heroicons-chevron-right"
          :ui="{ leadingIcon: 'ltr:rotate-180' }"
          :disabled="currentPage <= 1 || loading"
          @click="goTo(currentPage - 1)"
        >
          {{ label('requests.previous') }}
        </UButton>
        <span class="tabular-nums">{{ label('requests.page', { page: currentPage, last: lastPage }) }}</span>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          trailing-icon="i-heroicons-chevron-left"
          :ui="{ trailingIcon: 'ltr:rotate-180' }"
          :disabled="currentPage >= lastPage || loading"
          @click="goTo(currentPage + 1)"
        >
          {{ label('requests.next') }}
        </UButton>
      </div>
    </div>
  </SigningSection>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import SigningSection from './SigningSection.vue'
import SigningTable from './SigningTable.vue'
import { ALL_REQUEST_STATUSES, auditActionKey } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  requests: { type: [Object, Array], default: null },
  loading: { type: Boolean, default: false },
  pending: { type: Boolean, default: false },
  load: { type: Function, required: true },
  loadDetail: { type: Function, required: true },
  retry: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

const STATUSES = [ALL_REQUEST_STATUSES, 'attention_required', 'approval_recorded', 'processing', 'validating', 'preserving', 'finalizing', 'outcome_unknown', 'completed']
const { t, label, enumLabel, absolute, relative } = useSigningServiceFormat()

const filters = reactive({ status: ALL_REQUEST_STATUSES, workspace_id: '' })
const applied = reactive({ status: ALL_REQUEST_STATUSES, workspace_id: '' })
const expanded = ref(null)
const details = reactive({})

const rows = computed(() => props.requests?.data || (Array.isArray(props.requests) ? props.requests : []))
const currentPage = computed(() => Number(props.requests?.current_page || 1))
const lastPage = computed(() => Number(props.requests?.last_page || 1))
const total = computed(() => Number(props.requests?.total ?? rows.value.length))
const isFiltered = computed(() => filters.status !== ALL_REQUEST_STATUSES || filters.workspace_id !== '')
const appliedFiltered = computed(() => applied.status !== ALL_REQUEST_STATUSES || applied.workspace_id !== '')

const statusOptions = computed(() => STATUSES.map(value => ({
  label: value === ALL_REQUEST_STATUSES ? t('common.all') : enumLabel('request_status', value),
  value,
})))

const columns = computed(() => [
  { key: 'id', label: label('columns.id') },
  { key: 'workspace_id', label: label('columns.workspace_id') },
  { key: 'status', label: label('columns.status') },
  { key: 'attempts', label: label('columns.attempts') },
  { key: 'updated_at', label: label('columns.updated_at') },
  { key: 'actions', label: label('columns.actions'), hideLabel: true, class: 'text-end' },
])

function shortId(id) {
  const value = String(id ?? '')
  return value.length > 13 ? `${value.slice(0, 8)}…` : value
}

function statusColor(status) {
  if (status === 'attention_required' || status === 'failed') return 'error'
  if (status === 'outcome_unknown') return 'warning'
  if (status === 'completed') return 'success'
  return 'neutral'
}

function eventLabel(event) {
  if (String(event).startsWith('evidence.')) return enumLabel('audit_action', auditActionKey(event), event)
  const key = `admin.signing_service.requests.events.${event}`
  const translated = t(key)
  return translated === key ? String(event) : translated
}

function detailFacts(row, detail) {
  const facts = []
  if (detail.attention_reason) facts.push({ key: 'reason', label: label('requests.attention_reason'), value: detail.attention_reason, ltr: true })
  if (detail.attention_detail) facts.push({ key: 'detail', label: label('requests.attention_detail'), value: typeof detail.attention_detail === 'string' ? detail.attention_detail : JSON.stringify(detail.attention_detail), ltr: true })
  if (detail.next_attempt_at) facts.push({ key: 'next', label: label('requests.next_attempt'), value: absolute(detail.next_attempt_at) })
  facts.push({ key: 'full_id', label: label('columns.id'), value: row.id, ltr: true })
  if (row.form_id) facts.push({ key: 'form', label: label('requests.form'), value: row.form_id, ltr: true })
  if (detail.purpose_code) facts.push({ key: 'purpose', label: label('requests.purpose'), value: detail.purpose_code, ltr: true })
  if (detail.signer_capacity) facts.push({ key: 'capacity', label: label('requests.capacity'), value: detail.signer_capacity })
  if (detail.deliveries_count !== undefined) facts.push({ key: 'deliveries', label: label('requests.deliveries'), value: detail.deliveries_count, ltr: true })
  return facts
}

function toggle(row) {
  if (expanded.value === row.id) {
    expanded.value = null
    return
  }
  expanded.value = row.id
  if (details[row.id] && details[row.id] !== 'failed') return
  details[row.id] = 'loading'
  Promise.resolve(props.loadDetail(row.id))
    .then((detail) => { details[row.id] = detail || 'failed' })
    .catch(() => { details[row.id] = 'failed' })
}

function emitLoad(page = 1) {
  applied.status = filters.status
  applied.workspace_id = filters.workspace_id
  expanded.value = null
  return props.load({ status: filters.status, workspace_id: filters.workspace_id.trim() }, page)
}

function applyFilters() {
  return emitLoad(1)
}

function clearFilters() {
  filters.status = ALL_REQUEST_STATUSES
  filters.workspace_id = ''
  return emitLoad(1)
}

function goTo(page) {
  return props.load({ status: applied.status, workspace_id: applied.workspace_id.trim() }, page)
}

defineExpose({ filters })
</script>
