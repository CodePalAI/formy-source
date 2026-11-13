<template>
  <div class="mx-auto w-full max-w-6xl p-4 sm:p-6">
    <AppBreadcrumbs :items="breadcrumbs" />
    <section v-if="!ready" class="rounded-xl border border-neutral-200 bg-white p-6" role="status">
      טוענים…
    </section>

    <section v-else-if="!enabled" class="rounded-xl border border-neutral-200 bg-white p-6" data-testid="annual-reports-unavailable">
      <h1 class="text-xl font-semibold text-ink-900">העמוד אינו זמין</h1>
      <p class="mt-2 text-sm text-ink-600">האפשרות הזו לא הופעלה עבור החשבון או סביבת העבודה.</p>
    </section>

    <template v-else>
      <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="text-2xl font-semibold text-ink-900">דוחות שנתיים לחתימה</h1>
          <p class="mt-2 max-w-3xl text-sm leading-6 text-ink-600">
            מעלים את הדוח השנתי של הלקוח ושולחים אותו לחתימה בפעולה אחת. הלקוח מזין קוד לפני שהדוח מוצג לו,
            מאשר שקרא, חותם בציור חתימה, ושניכם מקבלים עותק חתום עם דף "נתיב החתימה".
          </p>
          <NuxtLink :to="{ name: 'annual-reports-help' }" class="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
            איך זה עובד ומה נשמר
          </NuxtLink>
        </div>
        <UButton color="primary" class="min-h-11" :disabled="!canWrite || !pdfAvailable" data-testid="annual-report-new" @click="createOpen = true">
          שליחת דוח לחתימה
        </UButton>
      </header>
      <p v-if="!pdfAvailable" class="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-800" role="status">
        עיבוד מסמכי PDF אינו זמין כרגע בהתקנה הזו, ולכן אי אפשר לשלוח דוחות חדשים.
      </p>

      <section class="mt-6 rounded-xl border border-neutral-200 bg-white p-4">
        <div class="flex flex-col gap-3 sm:flex-row">
          <UInput v-model="filters.search" :dir="fieldDir(filters.search)" placeholder="חיפוש לפי שם או דוא״ל" aria-label="חיפוש לפי שם או דוא״ל" class="sm:max-w-xs" :ui="{ base: 'min-h-11' }" />
          <USelect v-model="filters.status" :items="statusItems" aria-label="סינון לפי סטטוס" class="sm:w-48" :ui="{ base: 'min-h-11' }" />
          <UButton color="neutral" variant="outline" class="min-h-11" @click="loadList()">רענון</UButton>
        </div>

        <p v-if="listPending" class="mt-4 text-sm text-ink-600" role="status">טוענים…</p>
        <p v-else-if="listError" class="mt-4 text-sm text-red-600" role="alert">לא הצלחנו לטעון את הרשימה.</p>
        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full text-sm">
            <caption class="sr-only">דוחות שנשלחו לחתימה</caption>
            <thead class="text-ink-500">
              <tr>
                <th scope="col" class="p-2 text-start">לקוח</th>
                <th scope="col" class="p-2 text-start">דוח</th>
                <th scope="col" class="p-2 text-start">סטטוס</th>
                <th scope="col" class="p-2 text-start">נשלח</th>
                <th scope="col" class="p-2 text-start">פעולות</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="request in requests" :key="request.id" class="border-t border-neutral-100 align-top">
                <td class="p-2">
                  <span class="block font-medium text-ink-900" dir="auto">{{ request.client_name }}</span>
                  <span class="block text-ink-500" dir="ltr">{{ request.client_email }}</span>
                </td>
                <td class="p-2">
                  <span dir="auto">{{ request.tax_year ? `שנת המס ${request.tax_year}` : request.file_name }}</span>
                  <span class="block text-xs text-ink-500" dir="auto">{{ request.file_name }} · {{ request.page_count }} עמודים</span>
                </td>
                <td class="p-2">
                  <UBadge variant="subtle" :color="statusColor(request.status)">{{ statusLabel(request.status) }}</UBadge>
                  <span v-if="request.signed_at" class="mt-1 block text-xs text-ink-500">{{ formatDate(request.signed_at) }}</span>
                </td>
                <td class="p-2">{{ formatDate(request.sent_at || request.created_at) }}</td>
                <td class="p-2">
                  <div class="flex flex-wrap gap-2">
                    <UButton size="sm" color="neutral" variant="outline" class="min-h-11" @click="openDetails(request.id)">פרטים ויומן</UButton>
                    <UButton
                      v-if="request.signed_pdf_available"
                      size="sm"
                      color="primary"
                      variant="soft"
                      class="min-h-11"
                      :loading="busy === `download:${request.id}`"
                      @click="download(request)"
                    >
                      הורדת הדוח החתום
                    </UButton>
                  </div>
                </td>
              </tr>
              <tr v-if="!requests.length">
                <td class="p-4 text-center text-ink-500" colspan="5">עדיין לא נשלחו דוחות.</td>
              </tr>
            </tbody>
          </table>
          <nav v-if="meta.last_page > 1" class="mt-4 flex items-center justify-between gap-2" aria-label="עמודי הרשימה">
            <UButton color="neutral" variant="outline" class="min-h-11" :disabled="meta.current_page <= 1" @click="loadList(meta.current_page - 1)">הקודם</UButton>
            <span class="text-sm text-ink-600" role="status">עמוד {{ meta.current_page }} מתוך {{ meta.last_page }}</span>
            <UButton color="neutral" variant="outline" class="min-h-11" :disabled="meta.current_page >= meta.last_page" @click="loadList(meta.current_page + 1)">הבא</UButton>
          </nav>
        </div>
      </section>
    </template>

    <AnnualReportCreateModal
      v-model="createOpen"
      :limits="limits"
      :sms-available="smsAvailable"
      :statements="statements"
      :submit-request="createRequest"
      @created="onCreated"
    />

    <UModal v-model:open="detailsOpen" :ui="{ content: 'sm:max-w-5xl' }">
      <template #content>
        <div class="max-h-[90vh] overflow-y-auto p-5">
          <p v-if="detailsPending" role="status">טוענים…</p>
          <p v-else-if="detailsError" class="text-sm text-red-600" role="alert">לא הצלחנו לטעון את פרטי הדוח.</p>
          <AnnualReportDetails
            v-else-if="details"
            :request="details"
            :busy="busy && busy.endsWith(details.id) ? busy.split(':')[0] : null"
            @download="download"
            @resend="resend"
            @cancel="cancel"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import AnnualReportCreateModal from '~/components/annual-report/AnnualReportCreateModal.vue'
import AnnualReportDetails from '~/components/annual-report/AnnualReportDetails.vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import { annualReportsApi } from '~/api/annualReports'
import { useAnnualReportGate } from '~/composables/annual-report/useAnnualReportGate'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'

definePageMeta({ middleware: ['auth'], layout: 'dashboard' })

useOpnSeoMeta({ title: 'דוחות שנתיים לחתימה', robots: 'noindex, nofollow' })

const { locale } = useI18n()
const route = useRoute()
const router = useRouter()
const alert = useAlert()
const breadcrumbs = [{ label: 'דוחות שנתיים' }]
const { workspaceId, ready, enabled, canWrite, limits, smsAvailable, statements, query: gateQuery } = useAnnualReportGate()
const pdfAvailable = computed(() => gateQuery.data.value?.pdf_available !== false)
const createOpen = ref(false)
const listPending = ref(false)
const listError = ref(false)
const requests = ref([])
const meta = ref({ current_page: 1, last_page: 1, total: 0 })
// Not '': USelect renders each item through reka-ui's SelectItem, which throws
// on an empty-string value, and the page then fails again when it unmounts.
const ALL_STATUSES = 'all'
const filters = reactive({ search: '', status: ALL_STATUSES })
const detailsOpen = ref(false)
const detailsPending = ref(false)
const detailsError = ref(false)
const details = ref(null)
const busy = ref(null)
let searchTimer = null

const STATUS = {
  sent: ['נשלח', 'info'],
  opened: ['הקישור נפתח', 'warning'],
  verified: ['הקוד אומת', 'warning'],
  signed: ['נחתם', 'success'],
  cancelled: ['בוטל', 'neutral'],
  expired: ['פג תוקף', 'neutral'],
}
const statusItems = [
  { label: 'כל הסטטוסים', value: ALL_STATUSES },
  ...Object.entries(STATUS).map(([value, [label]]) => ({ label, value })),
]

function statusLabel(status) {
  return STATUS[status]?.[0] || status || '—'
}

function statusColor(status) {
  return STATUS[status]?.[1] || 'neutral'
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jerusalem',
  }).format(date)
}

function messageOf(error, fallback) {
  return readableServerMessage(error, { locale: locale.value }) || fallback
}

function loadList(page = 1) {
  if (!workspaceId.value || !enabled.value) return Promise.resolve()
  listPending.value = true
  listError.value = false
  const status = filters.status === ALL_STATUSES ? undefined : filters.status
  return annualReportsApi.list(workspaceId.value, { search: filters.search, status, page })
    .then((response) => {
      requests.value = response?.data || []
      meta.value = response?.meta || { current_page: 1, last_page: 1, total: requests.value.length }
    })
    .catch(() => {
      listError.value = true
    })
    .finally(() => {
      listPending.value = false
    })
}

function createRequest(body) {
  return annualReportsApi.create(workspaceId.value, body)
}

function onCreated(request) {
  alert.success(`הדוח נשלח ל${request?.client_name || 'לקוח'}.`)
  loadList()
}

function openDetails(id) {
  detailsOpen.value = true
  detailsPending.value = true
  detailsError.value = false
  return annualReportsApi.get(workspaceId.value, id)
    .then((response) => {
      details.value = response?.request || null
    })
    .catch(() => {
      detailsError.value = true
    })
    .finally(() => {
      detailsPending.value = false
    })
}

function refreshAfter(response) {
  if (response?.request) details.value = response.request
  return loadList(meta.value.current_page)
}

function resend(request) {
  if (!window.confirm('לשלוח ללקוח קישור חדש? הקישור הקודם יפסיק לעבוד.')) return Promise.resolve()
  busy.value = `resend:${request.id}`
  return annualReportsApi.resend(workspaceId.value, request.id)
    .then((response) => {
      alert.success('נשלח קישור חדש ללקוח.')
      return refreshAfter(response)
    })
    .catch(error => alert.error(messageOf(error, 'השליחה מחדש לא הצליחה.')))
    .finally(() => {
      busy.value = null
    })
}

function cancel(request) {
  if (!window.confirm('לבטל את הבקשה? הקישור שנשלח ללקוח יפסיק לעבוד.')) return Promise.resolve()
  busy.value = `cancel:${request.id}`
  return annualReportsApi.cancel(workspaceId.value, request.id)
    .then((response) => {
      alert.success('הבקשה בוטלה.')
      return refreshAfter(response)
    })
    .catch(error => alert.error(messageOf(error, 'הביטול לא הצליח.')))
    .finally(() => {
      busy.value = null
    })
}

function download(request) {
  busy.value = `download:${request.id}`
  return annualReportsApi.downloadSigned(workspaceId.value, request.id)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = request.tax_year ? `annual-report-${request.tax_year}-signed.pdf` : 'annual-report-signed.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
    .catch(error => alert.error(messageOf(error, 'ההורדה לא הצליחה.')))
    .finally(() => {
      busy.value = null
    })
}

watch(() => filters.status, () => loadList())
watch(() => filters.search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => loadList(), 300)
})

// The representative's copy email links here with ?request=<id>.
watch(enabled, (value) => {
  if (!value) return
  loadList()
  const requested = typeof route.query.request === 'string' ? route.query.request : null
  if (requested && /^[0-9a-f-]{36}$/i.test(requested)) {
    openDetails(requested)
    router.replace({ query: { ...route.query, request: undefined } })
  }
}, { immediate: true })

onBeforeUnmount(() => clearTimeout(searchTimer))
</script>
