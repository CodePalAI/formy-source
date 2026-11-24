<template>
  <article class="space-y-5" :aria-labelledby="headingId" data-testid="employees-station-detail">
    <!-- Title: the station's mark (its index) and name, its state, and who did what when. -->
    <header class="flex flex-wrap items-start gap-3">
      <EmployeesStation :index="item.station?.index ?? item.document_type?.index" :state="item.state" size="lg" />
      <div class="min-w-0 flex-1">
        <h2 :id="headingId" class="text-lg font-semibold text-ink-900">
          <span class="sr-only">{{ item.station?.index ?? item.document_type?.index }} · </span>
          {{ item.station?.name ?? item.document_type?.name }}
        </h2>
        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-600">
          <EmployeesStatusBadge :item-state="item.state" size="sm" />
          <span v-if="!item.required" class="text-xs text-ink-500">{{ t('employees.file.optional') }}</span>
          <span v-if="item.submitted_at">{{ t('employees.file.submitted_meta', { when: formatDateTime(item.submitted_at, locale) }) }}</span>
          <span v-if="item.reviewed_at">
            {{ item.reviewed_by?.name
              ? t('employees.file.reviewed_meta_by', { when: formatDateTime(item.reviewed_at, locale), name: item.reviewed_by.name })
              : t('employees.file.reviewed_meta', { when: formatDateTime(item.reviewed_at, locale) }) }}
          </span>
          <span v-if="item.due_date && !isItemDone(item.state)" class="tabular-nums">{{ t('employees.file.due_meta', { date: formatDate(item.due_date, locale) }) }}</span>
        </div>
      </div>
    </header>

    <p
      v-if="item.state === 'rejected' && item.rejection_reason"
      class="flex items-start gap-2 rounded-xl bg-[var(--color-state-danger-surface)] px-3.5 py-2.5 text-sm text-[var(--color-state-danger)]"
    >
      <UIcon name="i-heroicons-arrow-uturn-left" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        <span class="font-medium">{{ t('employees.file.returned_because') }}</span>
        {{ item.rejection_reason }}
        <span v-if="item.rejection_count > 1" class="text-xs opacity-80">{{ t('employees.file.rejection_count', { count: item.rejection_count }, item.rejection_count) }}</span>
      </span>
    </p>

    <!-- Actions: approve and return first, then the document itself. -->
    <div v-if="!rejecting" class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('employees.file.actions_aria')">
      <UButton
        v-if="canApprove"
        icon="i-heroicons-check"
        :label="t('employees.file.approve')"
        :loading="busy === 'approve'"
        :disabled="!!busy"
        class="emp-press"
        data-testid="employees-approve"
        @click="approve"
      >
        <template #trailing>
          <kbd class="ms-1 hidden rounded border border-white/40 px-1 text-xs font-normal sm:inline" aria-hidden="true">A</kbd>
        </template>
      </UButton>
      <UButton
        v-if="canReject"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-uturn-left"
        :label="t('employees.file.reject')"
        :disabled="!!busy"
        class="emp-press"
        data-testid="employees-reject"
        @click="startReject"
      >
        <template #trailing>
          <kbd class="ms-1 hidden rounded border border-ink-200 px-1 text-xs font-normal text-ink-500 sm:inline" aria-hidden="true">R</kbd>
        </template>
      </UButton>
      <UButton
        v-if="canReopen"
        color="neutral"
        variant="ghost"
        icon="i-heroicons-arrow-path"
        :label="t('employees.file.reopen')"
        :loading="busy === 'reopen'"
        :disabled="!!busy"
        @click="reopen"
      />
      <span v-if="canApprove || canReject || canReopen" class="hidden h-5 w-px bg-ink-200 sm:block" aria-hidden="true" />
      <UButton
        v-if="hasDocument"
        color="neutral"
        variant="ghost"
        icon="i-heroicons-arrow-down-tray"
        :label="t('employees.file.download_pdf')"
        data-testid="employees-item-download"
        @click="downloadItem"
      />
      <UButton
        v-if="hasDocument"
        color="neutral"
        variant="ghost"
        icon="i-heroicons-eye"
        :label="t('employees.file.view')"
        @click="viewItem"
      />
    </div>

    <EmployeesRejectForm
      v-else
      :busy="busy === 'reject'"
      :can-send="can('send')"
      :messaging="messaging"
      :has-phone="!!caseRow.phone"
      :has-email="!!caseRow.email"
      @submit="reject"
      @cancel="rejecting = false"
    />

    <EmployeesSendResult v-if="fixLink" :result="fixLink" :name="caseRow.full_name" />

    <p class="sr-only" aria-live="polite">{{ announcement }}</p>

    <!-- Viewer: states only. -->
    <p v-if="!can('files')" class="rounded-xl bg-ink-50/70 px-4 py-3 text-sm text-ink-600">{{ t('employees.file.viewer_note') }}</p>

    <template v-else>
      <div class="grid gap-5" :class="pages.length && hasExtracted ? 'xl:grid-cols-[minmax(0,1fr)_18rem]' : ''">
        <!-- The pages, as paper. -->
        <section v-if="pages.length" :aria-label="t('employees.file.pages_aria')">
          <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" :class="hasExtracted ? 'xl:grid-cols-3' : ''">
            <li v-for="(page, i) in pages" :key="page.id">
              <EmployeesPaperTile
                :page="page"
                :proposed="page.confirmed === false"
                :caption="pageCaption(page, i)"
                :label="t('employees.file.open_page', { n: i + 1, name: title })"
                @open="openLightbox(i)"
              />
            </li>
          </ul>
        </section>
        <EmployeesExtracted
          v-if="hasExtracted"
          :pages="pages"
          :case-id-number="caseRow.id_number ?? ''"
          :case-name="caseRow.full_name ?? ''"
        />
      </div>

      <EmployeesAnswers v-if="hasAnswers" :item="item" :fields="fields" />

      <div
        v-if="!pages.length && !hasAnswers && !isItemHandedIn(item.state)"
        class="flex items-start gap-3 rounded-xl border border-dashed border-ink-300 px-4 py-4 text-sm text-ink-600"
      >
        <EmployeesStation :index="item.station?.index ?? ''" state="missing" size="sm" />
        <p class="min-w-0">{{ t(`employees.file.waiting_for.${kind}`, { name: firstName(caseRow.full_name) }) }}</p>
      </div>

      <!-- HR uploads on the hire's behalf. -->
      <div v-if="canUpload" class="space-y-2">
        <div v-if="parts.length > 1" class="flex flex-wrap items-center gap-2 text-sm">
          <span class="text-ink-600">{{ t('employees.file.upload_part') }}</span>
          <USelect v-model="partKey" :items="parts.map((part) => ({ label: part.label, value: part.key }))" size="sm" class="min-w-[10rem]" />
        </div>
        <EmployeesDropZone
          compact
          :label="t('employees.file.upload_on_behalf')"
          :hint="uploadHint"
          :accept="ACCEPT_DOCUMENTS"
          :busy="uploader.busy.value"
          icon="i-heroicons-arrow-up-tray"
          testid="employees-item-upload"
          @files="(files) => uploadFile(files[0])"
        />
        <p v-if="uploader.error.value" class="text-sm text-[var(--color-state-danger)]" role="alert">{{ uploader.error.value }}</p>
      </div>
    </template>

    <EmployeesPageLightbox
      v-model:open="lightboxOpen"
      :pages="pages"
      :start="lightboxStart"
      :title="title"
      :can-download="can('files')"
      @download-page="downloadPage"
    />
  </article>
</template>

<script setup>
/**
 * One station of the employee file: the document under its index number,
 * its pages as paper beside what Formy read from them, the hire's answers,
 * and the reviewer's two verbs — approve (A) and return for a fix (R). Each
 * change is applied to the cached file at once, so the station mark in the
 * spine morphs on the click rather than after the round trip.
 */
import { computed, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { ACCEPT_DOCUMENTS } from '~/lib/employees/file-prep'
import { isItemDone, isItemHandedIn } from '~/lib/employees/status'
import { firstName, formatDate, formatDateTime } from '~/lib/employees/format'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesStatusBadge from '~/components/employees/console/EmployeesStatusBadge.vue'
import EmployeesSendResult from '~/components/employees/console/EmployeesSendResult.vue'
import EmployeesDropZone from '~/components/employees/console/EmployeesDropZone.vue'
import EmployeesPaperTile from '~/components/employees/console/file/EmployeesPaperTile.vue'
import EmployeesPageLightbox from '~/components/employees/console/file/EmployeesPageLightbox.vue'
import EmployeesExtracted from '~/components/employees/console/file/EmployeesExtracted.vue'
import EmployeesAnswers from '~/components/employees/console/file/EmployeesAnswers.vue'
import EmployeesRejectForm from '~/components/employees/console/file/EmployeesRejectForm.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { useEmployeesFiles } from '~/composables/employees/useEmployeesFiles'
import { useEmployeesUpload } from '~/composables/employees/useEmployeesUpload'

const props = defineProps({
  item: { type: Object, required: true },
  caseRow: { type: Object, required: true },
  fields: { type: Array, default: () => [] },
  messaging: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['reviewed'])

const { t, locale } = useI18n()
const alert = useAlert()
const { workspaceId, can } = useEmployeesGate()
const cache = useEmployeesCache()
const files = useEmployeesFiles()
const uploader = useEmployeesUpload()

const headingId = `emp-station-${useId()}`
const busy = ref(null)
const rejecting = ref(false)
const fixLink = ref(null)
const announcement = ref('')
const lightboxOpen = ref(false)
const lightboxStart = ref(0)

const caseId = computed(() => props.caseRow.id)
const kind = computed(() => props.item.document_type?.kind ?? props.item.station?.kind ?? 'upload')
const title = computed(() => `${props.item.station?.index ?? ''} · ${props.item.station?.name ?? props.item.document_type?.name ?? ''}`)
const pages = computed(() => props.item.pages ?? [])
const parts = computed(() => props.item.document_type?.parts ?? [])
const partKey = ref(null)

const hasExtracted = computed(() => pages.value.some((page) => Object.keys(page.extracted ?? {}).length || (page.warnings ?? []).length))
const hasAnswers = computed(() => kind.value === 'pension' || Object.keys(props.item.data ?? {}).length > 0 || props.item.signed || !!props.item.confirmed_at)
const hasDocument = computed(() => can('files') && isItemHandedIn(props.item.state))

const canApprove = computed(() => can('review') && ['review', 'submitted'].includes(props.item.state))
const canReject = computed(() => can('review') && ['review', 'submitted', 'approved'].includes(props.item.state))
const canReopen = computed(() => can('review') && ['approved', 'rejected'].includes(props.item.state))
const canUpload = computed(() => can('files') && ['upload', 'pension', 'contract'].includes(kind.value) && props.item.state !== 'approved')

const uploadHint = computed(() => {
  const progress = uploader.progress.value
  if (progress?.phase === 'preparing' && progress.total) return t('employees.file.preparing_pages', { done: progress.done, total: progress.total })
  if (progress?.phase === 'uploading') return t('employees.file.uploading')
  return t('employees.file.upload_on_behalf_hint')
})

watch(() => props.item.id, () => {
  rejecting.value = false
  fixLink.value = null
  partKey.value = parts.value[0]?.key ?? null
}, { immediate: true })

function pageCaption(page, i) {
  const part = parts.value.find((entry) => entry.key === page.part_key)
  return part ? `${part.label} · ${i + 1}` : t('employees.file.page_n', { n: i + 1 })
}

function openLightbox(i) {
  lightboxStart.value = i
  lightboxOpen.value = true
}

function failed(error, fallback) {
  alert.error(readableServerMessage(error, { locale: locale.value }) ?? t(fallback))
}

function applyResponse(response) {
  if (response?.item) cache.patchCase(caseId.value, { item: response.item, case: response.case })
  cache.caseChanged(caseId.value)
}

function optimistic(state) {
  const before = props.item
  cache.patchCase(caseId.value, { item: { id: before.id, state, station: { ...before.station, state } } })
  return () => cache.patchCase(caseId.value, { item: { id: before.id, state: before.state, station: before.station } })
}

function approve() {
  if (!canApprove.value || busy.value) return
  busy.value = 'approve'
  const revert = optimistic('approved')
  employeesApi.items.approve(workspaceId.value, caseId.value, props.item.id)
    .then((response) => {
      applyResponse(response)
      announcement.value = t('employees.file.approved_announce', { name: title.value })
      emit('reviewed', { action: 'approve', item: props.item })
    })
    .catch((error) => {
      revert()
      failed(error, 'employees.file.approve_error')
    })
    .finally(() => {
      busy.value = null
    })
}

function startReject() {
  if (!canReject.value || busy.value) return
  fixLink.value = null
  rejecting.value = true
}

function reject({ reason, notify }) {
  busy.value = 'reject'
  employeesApi.items.reject(workspaceId.value, caseId.value, props.item.id, { reason, notify })
    .then((response) => {
      applyResponse(response)
      rejecting.value = false
      fixLink.value = response?.fix_link && notify !== 'none'
        ? { url: response.fix_link.url, expires_at: response.fix_link.expires_at, channel: notify, delivery: response.fix_link.delivery ?? {} }
        : null
      announcement.value = t('employees.file.rejected_announce', { name: title.value })
      emit('reviewed', { action: 'reject', item: props.item })
    })
    .catch((error) => failed(error, 'employees.file.reject_error'))
    .finally(() => {
      busy.value = null
    })
}

function reopen() {
  if (!canReopen.value || busy.value) return
  busy.value = 'reopen'
  const revert = optimistic('review')
  employeesApi.items.reopen(workspaceId.value, caseId.value, props.item.id)
    .then((response) => {
      applyResponse(response)
      announcement.value = t('employees.file.reopened_announce', { name: title.value })
    })
    .catch((error) => {
      revert()
      failed(error, 'employees.file.reopen_error')
    })
    .finally(() => {
      busy.value = null
    })
}

function downloadItem() {
  files.download(() => employeesApi.items.download(workspaceId.value, caseId.value, props.item.id))
}

function viewItem() {
  files.openInNewTab(() => employeesApi.items.view(workspaceId.value, caseId.value, props.item.id))
}

function downloadPage(page) {
  files.download(() => employeesApi.files.downloadPage(workspaceId.value, caseId.value, page.id))
}

function uploadFile(file) {
  if (!file) return
  uploader.upload(caseId.value, file, {
    item_id: props.item.id,
    part_key: partKey.value ?? undefined,
    intent: 'item',
    submit: true,
  })
    .then(() => {
      cache.caseChanged(caseId.value)
      alert.success(t('employees.file.uploaded', { name: title.value }))
    })
    .catch(() => {})
}

defineExpose({ approve, startReject })
</script>

<style scoped>
.emp-press:active {
  transform: scale(0.98);
  transition-duration: 0s;
}
</style>
