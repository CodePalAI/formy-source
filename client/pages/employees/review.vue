<template>
  <div class="space-y-5" data-testid="employees-review">
    <EmployeesNoAccess v-if="!can('files')" />

    <template v-else>
      <header class="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div class="min-w-0 flex-1">
          <h1 class="text-2xl font-semibold text-ink-900 sm:text-3xl">{{ t('employees.review.title') }}</h1>
          <p class="mt-1 text-sm text-ink-600" aria-live="polite">
            <template v-if="queue.isPending.value">&nbsp;</template>
            <template v-else-if="entries.length">{{ t('employees.review.count', { count: entries.length }, entries.length) }}</template>
            <template v-else>{{ t('employees.review.count_none') }}</template>
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <USelect
            :model-value="filters.document_type_id || ALL"
            :items="documentTypeItems"
            class="w-48"
            :aria-label="t('employees.review.filter_document')"
            @update:model-value="(value) => setFilter('document_type_id', value)"
          />
          <USelect
            :model-value="filters.contract_type_id || ALL"
            :items="contractTypeItems"
            class="w-44"
            :aria-label="t('employees.review.filter_contract')"
            @update:model-value="(value) => setFilter('contract_type_id', value)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-heroicons-command-line"
            :label="t('employees.review.shortcuts')"
            class="hidden sm:inline-flex"
            @click="helpOpen = true"
          />
        </div>
      </header>

      <!-- Loading: the queue's shape. -->
      <div v-if="queue.isPending.value" class="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]" aria-busy="true">
        <span class="sr-only" role="status">{{ t('common.loading') }}</span>
        <div class="space-y-2" aria-hidden="true">
          <span v-for="n in 6" :key="n" class="block h-14 animate-pulse rounded-xl bg-ink-50" />
        </div>
        <div class="h-96 animate-pulse rounded-2xl bg-ink-50" aria-hidden="true" />
      </div>

      <DashboardErrorState
        v-else-if="queue.isError.value"
        :title="t('employees.review.load_error')"
        :loading="queue.isFetching.value"
        @retry="queue.refetch()"
      />

      <!-- Nothing waiting: say so, and what brings work here. -->
      <div v-else-if="!entries.length" class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-14 text-center">
        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-state-done-surface)] text-[var(--color-state-done)]" aria-hidden="true">
          <UIcon name="i-heroicons-check" class="h-6 w-6" />
        </span>
        <h2 class="mt-4 text-lg font-semibold text-ink-900">
          {{ filtered ? t('employees.review.filtered_empty_title') : t('employees.review.empty_title') }}
        </h2>
        <p class="mt-1.5 text-sm leading-6 text-ink-600">
          {{ filtered ? t('employees.review.filtered_empty_body') : t('employees.review.empty_body') }}
        </p>
        <UButton
          v-if="filtered"
          class="mt-5"
          color="neutral"
          variant="outline"
          :label="t('employees.console.clear_filters')"
          @click="clearFilters"
        />
        <UButton v-else class="mt-5" color="neutral" variant="outline" :label="t('employees.console.back_overview')" :to="{ name: 'employees' }" />
      </div>

      <div v-else class="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <!-- The queue. -->
        <nav class="lg:sticky lg:top-20 lg:self-start" :aria-label="t('employees.review.list_aria')">
          <ol ref="listEl" class="max-h-[40vh] space-y-1 overflow-y-auto overscroll-contain lg:max-h-[calc(100vh-7rem)]">
            <li v-for="entry in entries" :key="entry.item_id">
              <button
                type="button"
                class="emp-queue-row flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
                :class="entry.item_id === current?.item_id ? 'bg-white shadow-xs ring-1 ring-ink-200' : 'hover:bg-ink-50'"
                :aria-current="entry.item_id === current?.item_id ? 'true' : undefined"
                :data-item-id="entry.item_id"
                @click="select(entry.item_id)"
              >
                <EmployeesStation :index="entry.station?.index ?? ''" :state="entry.station?.state ?? 'review'" size="sm" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-medium text-ink-900">{{ entry.case?.full_name }}</span>
                  <span class="block truncate text-xs text-ink-500">
                    <span class="tabular-nums">{{ entry.station?.index }}</span> · {{ entry.station?.name }}
                  </span>
                </span>
                <span
                  class="shrink-0 text-xs tabular-nums"
                  :class="(entry.waiting_days ?? 0) >= 3 ? 'text-[var(--color-state-review-ink)]' : 'text-ink-500'"
                >{{ waitingShort(entry) }}</span>
              </button>
            </li>
          </ol>
        </nav>

        <!-- The document under review. -->
        <section
          class="relative min-w-0 rounded-2xl border border-ink-200 bg-white p-4 shadow-xs sm:p-6"
          :aria-label="t('employees.review.preview_aria')"
        >
          <Transition :name="motionName">
            <article v-if="current" :key="current.item_id" class="space-y-5">
              <header class="flex flex-wrap items-start gap-3">
                <EmployeesStation :index="current.station?.index ?? ''" :state="current.station?.state ?? 'review'" size="lg" />
                <div class="min-w-0 flex-1">
                  <h2 class="text-lg font-semibold text-ink-900">
                    <span class="tabular-nums">{{ current.station?.index }}</span>
                    <span class="text-ink-300" aria-hidden="true"> · </span>
                    {{ current.station?.name }}
                  </h2>
                  <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-600">
                    <NuxtLink
                      :to="fileLink(current)"
                      class="font-medium text-ink-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
                    >{{ current.case?.full_name }}</NuxtLink>
                    <bdi v-if="current.case?.id_number" dir="ltr" class="tabular-nums">{{ current.case.id_number }}</bdi>
                    <span v-if="current.case?.contract_type_name">{{ current.case.contract_type_name }}</span>
                    <span class="tabular-nums">{{ waitingLong(current) }}</span>
                  </p>
                </div>
              </header>

              <div v-if="!rejecting" class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('employees.file.actions_aria')">
                <UButton
                  v-if="can('review')"
                  icon="i-heroicons-check"
                  :label="t('employees.file.approve')"
                  class="emp-press"
                  data-testid="employees-review-approve"
                  @click="approve"
                >
                  <template #trailing>
                    <kbd class="ms-1 hidden rounded border border-white/40 px-1 text-xs font-normal sm:inline" aria-hidden="true">A</kbd>
                  </template>
                </UButton>
                <UButton
                  v-if="can('review')"
                  color="neutral"
                  variant="outline"
                  icon="i-heroicons-arrow-uturn-left"
                  :label="t('employees.file.reject')"
                  class="emp-press"
                  @click="rejecting = true"
                >
                  <template #trailing>
                    <kbd class="ms-1 hidden rounded border border-ink-200 px-1 text-xs font-normal text-ink-500 sm:inline" aria-hidden="true">R</kbd>
                  </template>
                </UButton>
                <UButton
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-folder-open"
                  :label="t('employees.review.open_file')"
                  :to="fileLink(current)"
                >
                  <template #trailing>
                    <kbd class="ms-1 hidden rounded border border-ink-200 px-1 text-xs font-normal text-ink-500 sm:inline" aria-hidden="true">O</kbd>
                  </template>
                </UButton>
                <span class="ms-auto text-xs tabular-nums text-ink-500">{{ t('employees.review.position', { n: currentIndex + 1, total: entries.length }) }}</span>
              </div>

              <EmployeesRejectForm
                v-else
                :busy="rejectBusy"
                :can-send="can('send')"
                :messaging="settings?.messaging"
                :has-phone="true"
                :has-email="true"
                @submit="reject"
                @cancel="rejecting = false"
              />

              <div class="grid gap-5" :class="currentPages.length && hasExtracted ? 'xl:grid-cols-[minmax(0,1fr)_18rem]' : ''">
                <ul v-if="currentPages.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3" :class="hasExtracted ? '' : 'lg:grid-cols-4'">
                  <li v-for="(page, i) in currentPages" :key="page.id">
                    <EmployeesPaperTile
                      :page="page"
                      :caption="t('employees.file.page_n', { n: i + 1 })"
                      :label="t('employees.file.open_page', { n: i + 1, name: current.station?.name ?? '' })"
                      @open="openLightbox(i)"
                    />
                  </li>
                </ul>
                <EmployeesExtracted
                  v-if="hasExtracted"
                  :pages="extractedPages"
                  :case-id-number="current.case?.id_number ?? ''"
                  :case-name="current.case?.full_name ?? ''"
                />
              </div>

              <EmployeesAnswers v-if="hasAnswers" :item="answersItem" :fields="fieldsFor(current)" />
            </article>
          </Transition>
        </section>
      </div>
    </template>

    <p class="sr-only" aria-live="polite">{{ announcement }}</p>

    <EmployeesPageLightbox
      v-if="current"
      v-model:open="lightboxOpen"
      :pages="currentPages"
      :start="lightboxStart"
      :title="`${current.station?.index ?? ''} · ${current.station?.name ?? ''}`"
      can-download
      @download-page="downloadPage"
    />

    <!-- The fix link, when it needs HR's hand (WhatsApp, or a failed SMS). -->
    <UModal v-model:open="fixOpen" :title="t('employees.review.fix_link_title')" :content="{ dir: direction }">
      <template #body>
        <EmployeesSendResult v-if="fixResult" :result="fixResult.result" :name="fixResult.name" />
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton color="neutral" variant="outline" :label="t('common.close')" @click="fixOpen = false" />
        </div>
      </template>
    </UModal>

    <!-- The keys. -->
    <UModal v-model:open="helpOpen" :title="t('employees.review.shortcuts')" :content="{ dir: direction }">
      <template #body>
        <dl class="space-y-2.5 text-sm">
          <div v-for="row in shortcutRows" :key="row.label" class="flex items-center justify-between gap-4">
            <dt class="text-ink-700">{{ row.label }}</dt>
            <dd class="flex gap-1">
              <kbd v-for="key in row.keys" :key="key.icon ?? key" class="inline-flex min-w-[1.75rem] items-center justify-center rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-xs font-medium text-ink-700">
                <template v-if="key.icon">
                  <UIcon :name="key.icon" class="size-3.5" aria-hidden="true" />
                  <span class="sr-only">{{ key.label }}</span>
                </template>
                <template v-else>{{ key }}</template>
              </kbd>
            </dd>
          </div>
        </dl>
      </template>
    </UModal>
  </div>
</template>

<script setup>
/**
 * The review queue: everything waiting for a reviewer, oldest first, one
 * document at a time with its pages, what Formy read and the hire's answers.
 * It is built for the keyboard — J/K or the arrows to move, A to approve, R
 * to return for a fix, O to open the file, ? for the keys. Approving moves
 * on at once (the server catches up behind) and the toast can undo it.
 */
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { prefersReducedMotion } from '~/lib/motion/spring'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesNoAccess from '~/components/employees/console/EmployeesNoAccess.vue'
import EmployeesSendResult from '~/components/employees/console/EmployeesSendResult.vue'
import EmployeesPaperTile from '~/components/employees/console/file/EmployeesPaperTile.vue'
import EmployeesPageLightbox from '~/components/employees/console/file/EmployeesPageLightbox.vue'
import EmployeesExtracted from '~/components/employees/console/file/EmployeesExtracted.vue'
import EmployeesAnswers from '~/components/employees/console/file/EmployeesAnswers.vue'
import EmployeesRejectForm from '~/components/employees/console/file/EmployeesRejectForm.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import {
  useContractTypes,
  useDocumentTypes,
  useEmployeesCache,
  useEmployeesSettings,
  useReviewQueue,
} from '~/composables/employees/useEmployeesQueries'
import { useEmployeesFiles } from '~/composables/employees/useEmployeesFiles'
import { useEmployeesShortcuts } from '~/composables/employees/useEmployeesShortcuts'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const ALL = '__all__'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const alert = useAlert()
const { direction } = useAppDirection()
const { workspaceId, can } = useEmployeesGate()
const cache = useEmployeesCache()
const files = useEmployeesFiles()

useChildBreadcrumbs(() => [{ label: t('employees.review.title') }])
useOpnSeoMeta({ title: () => `${t('employees.review.title')} · ${t('employees.product_name')}` })

const filters = computed(() => ({
  document_type_id: route.query.document_type_id ? String(route.query.document_type_id) : '',
  contract_type_id: route.query.contract_type_id ? String(route.query.contract_type_id) : '',
}))
const filtered = computed(() => !!(filters.value.document_type_id || filters.value.contract_type_id))

const queue = useReviewQueue(filters)
const { data: settings } = useEmployeesSettings()
const { data: documentTypes } = useDocumentTypes()
const { data: contractTypes } = useContractTypes()

const handled = reactive(new Set())
const currentId = ref(null)
const rejecting = ref(false)
const rejectBusy = ref(false)
const announcement = ref('')
const lightboxOpen = ref(false)
const lightboxStart = ref(0)
const helpOpen = ref(false)
const fixOpen = ref(false)
const fixResult = ref(null)
const listEl = ref(null)

const entries = computed(() => (queue.data.value?.data ?? []).filter((entry) => !handled.has(entry.item_id)))
const current = computed(() => entries.value.find((entry) => entry.item_id === currentId.value) ?? entries.value[0] ?? null)
const currentIndex = computed(() => Math.max(0, entries.value.findIndex((entry) => entry.item_id === current.value?.item_id)))
const currentPages = computed(() => current.value?.pages ?? [])
const motionName = computed(() => (prefersReducedMotion() ? '' : 'emp-swap'))

/** The entry's own warnings ride on its first page, where Extracted reads them. */
const extractedPages = computed(() => {
  const extra = current.value?.warnings ?? []
  const pages = currentPages.value
  if (!extra.length) return pages
  if (!pages.length) return [{ id: 'warnings', extracted: {}, warnings: extra }]
  return pages.map((page, i) => (i === 0 ? { ...page, warnings: [...new Set([...(page.warnings ?? []), ...extra])] } : page))
})
const hasExtracted = computed(() => extractedPages.value.some((page) => Object.keys(page.extracted ?? {}).length || (page.warnings ?? []).length))

const answersItem = computed(() => {
  const entry = current.value
  if (!entry) return {}
  return { id: entry.item_id, station: entry.station, document_type: { kind: entry.station?.kind }, data: entry.data, signed: entry.signed, signature_url: entry.signature_url, confirmed_at: entry.confirmed_at }
})
const hasAnswers = computed(() => {
  const entry = current.value
  return !!entry && (entry.station?.kind === 'pension' || Object.keys(entry.data ?? {}).length > 0 || entry.signed || !!entry.confirmed_at)
})

const documentTypeItems = computed(() => [
  { label: t('employees.review.all_documents'), value: ALL },
  ...(documentTypes.value ?? []).filter((type) => !type.archived_at).map((type) => ({ label: `${type.index_number} · ${type.name}`, value: String(type.id) })),
])
const contractTypeItems = computed(() => [
  { label: t('employees.console.filter_contract_all'), value: ALL },
  ...(contractTypes.value ?? []).filter((type) => !type.archived_at).map((type) => ({ label: type.name, value: String(type.id) })),
])

const shortcutRows = computed(() => [
  { label: t('employees.review.key_next'), keys: ['J', { icon: 'i-heroicons-arrow-down', label: t('employees.review.key_arrow_down') }] },
  { label: t('employees.review.key_prev'), keys: ['K', { icon: 'i-heroicons-arrow-up', label: t('employees.review.key_arrow_up') }] },
  { label: t('employees.file.approve'), keys: ['A'] },
  { label: t('employees.file.reject'), keys: ['R'] },
  { label: t('employees.review.open_file'), keys: ['O'] },
  { label: t('employees.review.key_help'), keys: ['?'] },
])

// A refetch that drops handled entries no longer needs them remembered.
watch(() => queue.data.value, (data) => {
  const live = new Set((data?.data ?? []).map((entry) => entry.item_id))
  Array.from(handled).forEach((id) => {
    if (!live.has(id)) handled.delete(id)
  })
})

watch(() => current.value?.item_id, (id) => {
  rejecting.value = false
  if (id == null) return
  nextTick(() => listEl.value?.querySelector(`[data-item-id="${id}"]`)?.scrollIntoView?.({ block: 'nearest' }))
})

function setFilter(key, value) {
  const query = { ...route.query }
  if (!value || value === ALL) delete query[key]
  else query[key] = value
  currentId.value = null
  router.replace({ query })
}

function clearFilters() {
  const query = { ...route.query }
  delete query.document_type_id
  delete query.contract_type_id
  router.replace({ query })
}

function select(id) {
  currentId.value = id
}

function step(delta) {
  const next = entries.value[currentIndex.value + delta]
  if (next) currentId.value = next.item_id
}

function fileLink(entry) {
  return { name: 'employees-id', params: { id: entry.case?.id }, query: { doc: String(entry.item_id) } }
}

function openFile() {
  if (current.value) router.push(fileLink(current.value))
}

function waitingShort(entry) {
  const days = Number(entry.waiting_days ?? 0)
  return t('employees.review.waiting_short', { count: days }, days)
}

function waitingLong(entry) {
  const days = Number(entry.waiting_days ?? 0)
  return t('employees.console.reason.review_waiting', { count: days }, days)
}

function fieldsFor(entry) {
  const typeId = entry.station?.document_type_id
  return (documentTypes.value ?? []).find((type) => String(type.id) === String(typeId))?.fields ?? []
}

function openLightbox(i) {
  lightboxStart.value = i
  lightboxOpen.value = true
}

function downloadPage(page) {
  const entry = current.value
  if (entry) files.download(() => employeesApi.files.downloadPage(workspaceId.value, entry.case?.id, page.id))
}

/** Hides the entry and moves to the one after it (or before, at the end). */
function advancePast(entry) {
  const list = entries.value
  const index = list.findIndex((candidate) => candidate.item_id === entry.item_id)
  const next = list[index + 1] ?? list[index - 1] ?? null
  handled.add(entry.item_id)
  currentId.value = next?.item_id ?? null
}

function restore(entry) {
  handled.delete(entry.item_id)
  currentId.value = entry.item_id
}

function label(entry) {
  return `${entry.case?.full_name ?? ''} · ${entry.station?.index ?? ''} ${entry.station?.name ?? ''}`
}

function undo(entry) {
  employeesApi.items.reopen(workspaceId.value, entry.case?.id, entry.item_id)
    .then(() => {
      restore(entry)
      announcement.value = t('employees.review.undone', { name: label(entry) })
      cache.caseChanged(entry.case?.id)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.file.reopen_error'))
    })
}

function approve() {
  const entry = current.value
  if (!entry || !can('review') || rejecting.value) return
  advancePast(entry)
  announcement.value = t('employees.review.approved', { name: label(entry) })
  employeesApi.items.approve(workspaceId.value, entry.case?.id, entry.item_id)
    .then(() => {
      alert.success({
        title: t('employees.review.approved_title'),
        description: label(entry),
        actions: [{ label: t('employees.review.undo'), color: 'neutral', variant: 'outline', onClick: () => undo(entry) }],
      }, 6000)
      cache.caseChanged(entry.case?.id)
    })
    .catch((error) => {
      restore(entry)
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.file.approve_error'))
    })
}

function startReject() {
  if (current.value && can('review')) rejecting.value = true
}

function reject({ reason, notify }) {
  const entry = current.value
  if (!entry) return
  rejectBusy.value = true
  employeesApi.items.reject(workspaceId.value, entry.case?.id, entry.item_id, { reason, notify })
    .then((response) => {
      rejecting.value = false
      advancePast(entry)
      announcement.value = t('employees.review.rejected', { name: label(entry) })
      const delivery = response?.fix_link?.delivery
      if (response?.fix_link && notify !== 'none' && delivery?.status !== 'sent') {
        fixResult.value = {
          name: entry.case?.full_name ?? '',
          result: { url: response.fix_link.url, expires_at: response.fix_link.expires_at, channel: notify, delivery: delivery ?? {} },
        }
        fixOpen.value = true
      } else {
        alert.success(t('employees.review.rejected', { name: label(entry) }))
      }
      cache.caseChanged(entry.case?.id)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.file.reject_error'))
    })
    .finally(() => {
      rejectBusy.value = false
    })
}

useEmployeesShortcuts({
  'j': () => step(1),
  'ArrowDown': () => step(1),
  'k': () => step(-1),
  'ArrowUp': () => step(-1),
  'a': approve,
  'r': startReject,
  'o': openFile,
  '?': () => {
    helpOpen.value = !helpOpen.value
  },
}, { enabled: computed(() => can('files') && !rejecting.value) })
</script>

<style scoped>
.emp-queue-row:active,
.emp-press:active {
  transform: scale(0.98);
  transition-duration: 0s;
}

.emp-swap-enter-active {
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-swap-leave-active {
  position: absolute;
  inset-inline: 1rem;
  top: 1rem;
  transition: opacity var(--dur-fast) var(--ease-out);
}

@media (min-width: 640px) {
  .emp-swap-leave-active {
    inset-inline: 1.5rem;
    top: 1.5rem;
  }
}

.emp-swap-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.emp-swap-leave-to {
  opacity: 0;
}
</style>
