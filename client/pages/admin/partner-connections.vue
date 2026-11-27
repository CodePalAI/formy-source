<template>
  <div class="space-y-3">
    <BackofficeListShell
      title="חיבורי שותפים"
      description="חשבונות שהגיעו דרך Fireberry, CashCow או Morning והתקדמות המשפך שלהם."
      :data="data"
      :is-loading="isLoading"
      :is-fetching="isFetching"
      :is-filtered="isFiltered"
      :per-page="filters.per_page"
      :error="error"
      @update:page="(p) => (filters.page = p)"
      @update:per-page="(size) => (filters.per_page = size)"
      @refresh="refetch"
      @clear-filters="reset"
    >
      <template #filters>
        <UInput
          v-model="filters.q"
          :dir="fieldDir(filters.q)"
          icon="i-heroicons-magnifying-glass"
          placeholder="חיפוש לפי ארגון, מזהה או אימייל בעלים"
          aria-label="חיפוש חיבורי שותפים"
          class="min-w-64 flex-1"
        />
        <USelect v-model="filters.partner" :items="partnerOptions" class="w-40" aria-label="שותף" />
        <USelect v-model="filters.status" :items="statusOptions" class="w-44" aria-label="סטטוס" />
      </template>

      <template #table="{ rows }">
        <UTable :data="rows" :columns="columns">
          <template #org-cell="{ row }">
            <button
              type="button"
              class="flex min-w-0 flex-col rounded text-start hover:text-primary-600 focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none"
              @click="openDetail(row.original)"
            >
              <span class="truncate font-medium text-neutral-900 dark:text-neutral-100" dir="auto">
                {{ row.original.external_org_name || 'ארגון ללא שם' }}
              </span>
              <span class="font-mono text-xs text-neutral-400" dir="ltr">{{ row.original.external_org_id }}</span>
            </button>
          </template>
          <template #partner-cell="{ row }">
            <PartnerBadge :connections="[{ partner: row.original.partner, status: row.original.status }]" />
          </template>
          <template #owner-cell="{ row }">
            <NuxtLink
              v-if="row.original.owner"
              :to="`/admin/users?q=${encodeURIComponent(row.original.owner.email)}`"
              class="text-xs text-primary-600 hover:underline dark:text-primary-400"
              dir="ltr"
            >{{ row.original.owner.email }}</NuxtLink>
            <span v-else class="text-xs text-neutral-400">—</span>
          </template>
          <template #workspace-cell="{ row }">
            <NuxtLink
              v-if="row.original.workspace"
              :to="`/admin/workspaces?q=${encodeURIComponent(row.original.workspace.name || row.original.workspace.id)}`"
              class="text-xs text-primary-600 hover:underline dark:text-primary-400"
              dir="auto"
            >{{ row.original.workspace.name || `#${row.original.workspace.id}` }}</NuxtLink>
            <span v-else class="text-xs text-neutral-400">—</span>
          </template>
          <template #installed-cell="{ row }">
            <span class="text-xs" dir="auto">{{ row.original.installed_by_name || row.original.installed_by_external_user_id || '—' }}</span>
          </template>
          <template #funnel-cell="{ row }">
            <UTooltip :text="funnelTooltip(row.original.funnel_progress)">
              <UBadge color="neutral" variant="subtle" size="sm" dir="ltr">
                {{ funnelProgressLabel(row.original.funnel_progress) }}
              </UBadge>
            </UTooltip>
          </template>
          <template #first_seen_at-cell="{ row }"><span class="font-mono text-xs" dir="ltr">{{ formatDate(row.original.first_seen_at) }}</span></template>
          <template #last_seen_at-cell="{ row }"><span class="font-mono text-xs" dir="ltr">{{ formatDate(row.original.last_seen_at) }}</span></template>
        </UTable>
      </template>
    </BackofficeListShell>

    <USlideover v-model:open="isDetailOpen" side="left" :ui="{ content: 'sm:max-w-2xl' }">
      <template #header>
        <div class="min-w-0">
          <h2 class="truncate text-base font-semibold" dir="auto">{{ selected?.external_org_name || selected?.external_org_id }}</h2>
          <PartnerBadge v-if="selected" :connections="[{ partner: selected.partner, status: selected.status }]" />
        </div>
      </template>
      <template #body>
        <div v-if="isDetailLoading" class="space-y-2"><USkeleton v-for="i in 6" :key="i" class="h-8" /></div>
        <div v-else-if="detailError" class="text-sm text-rose-600">לא הצלחנו לטעון את החיבור.</div>
        <div v-else-if="detail?.data" class="space-y-5 text-sm">
          <section>
            <h3 class="mb-2 font-semibold">משפך</h3>
            <ol class="space-y-2">
              <li v-for="step in detail.data.funnel" :key="step.step" class="flex items-center justify-between gap-3 border-b border-neutral-100 pb-2 dark:border-neutral-800">
                <span>{{ partnerFunnelLabel(step.step) }}</span>
                <span class="font-mono text-xs" dir="ltr">{{ formatDate(step.at) || '—' }}</span>
              </li>
            </ol>
          </section>
          <section class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
              <h3 class="font-semibold">ניסיון פיירברי</h3>
              <p v-if="detail.data.trial">{{ detail.data.trial.days_left }} ימים · {{ detail.data.trial.sms_used }}/{{ detail.data.trial.sms_allowance }} SMS</p>
              <p v-else class="text-neutral-500">אין ניסיון פעיל.</p>
            </div>
            <div class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
              <h3 class="font-semibold">סנכרון רקע</h3>
              <p>{{ detail.data.background_sync?.status || '—' }}</p>
            </div>
            <div class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
              <h3 class="font-semibold">זהויות</h3>
              <p dir="ltr">{{ JSON.stringify(detail.data.counts.identities || {}) }}</p>
            </div>
            <div class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
              <h3 class="font-semibold">שליחות ומענים</h3>
              <p>{{ detail.data.counts.fill_links.sent }} נשלחו · {{ detail.data.counts.fill_links.completed }} הושלמו</p>
            </div>
          </section>
          <section v-if="detail.data.last_error?.code" class="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100">
            <h3 class="font-semibold">שגיאה אחרונה</h3>
            <p><span dir="ltr">{{ detail.data.last_error.code }}</span> · {{ formatDate(detail.data.last_error.at) }}</p>
          </section>
        </div>
      </template>
    </USlideover>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useBackofficePartnerConnection, useBackofficePartnerConnections } from '~/composables/query/useBackoffice.js'
import PartnerBadge from '~/components/backoffice/PartnerBadge.vue'
import { funnelProgressLabel, partnerFunnelLabel } from '~/lib/backoffice/partner-connections.js'
import { fieldDir } from '~/lib/bidi.js'
import { parseTimestamp } from '~/lib/timestamps.js'

definePageMeta({ middleware: 'admin', layout: 'dashboard' })

const defaultFilters = { q: '', partner: 'all', status: 'all', page: 1, per_page: 25 }
const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters, { debounceKeys: ['q'] })
const { data, isLoading, isFetching, error, refetch } = useBackofficePartnerConnections(params)

const partnerOptions = [
  { label: 'כל השותפים', value: 'all' },
  { label: 'Fireberry', value: 'fireberry' },
  { label: 'CashCow', value: 'cashcow' },
  { label: 'Morning', value: 'morning' },
]
const statusOptions = [
  { label: 'כל הסטטוסים', value: 'all' },
  { label: 'זוהה', value: 'provisional' },
  { label: 'מאומת', value: 'verified' },
  { label: 'מחובר', value: 'token_connected' },
  { label: 'מנותק', value: 'disconnected' },
]
const columns = [
  { accessorKey: 'org', header: 'ארגון' },
  { accessorKey: 'partner', header: 'שותף' },
  { accessorKey: 'owner', header: 'בעלים' },
  { accessorKey: 'workspace', header: 'סביבת עבודה' },
  { accessorKey: 'installed', header: 'הותקן על ידי' },
  { accessorKey: 'funnel', header: 'משפך' },
  { accessorKey: 'first_seen_at', header: 'נראה לראשונה' },
  { accessorKey: 'last_seen_at', header: 'נראה לאחרונה' },
]

const selected = ref(null)
const isDetailOpen = ref(false)
const detailId = computed(() => (isDetailOpen.value ? selected.value?.id : null))
const { data: detail, isLoading: isDetailLoading, error: detailError } = useBackofficePartnerConnection(detailId)

function openDetail(row) {
  selected.value = row
  isDetailOpen.value = true
}
function funnelTooltip(progress) {
  return (progress?.steps || []).map((step) => `${partnerFunnelLabel(step.step)}: ${step.done ? 'בוצע' : '—'}`).join('\n')
}
function formatDate(iso) {
  const date = parseTimestamp(iso)
  if (!date) return ''
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(date)
}
</script>
