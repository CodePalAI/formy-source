<template>
  <section
    ref="root"
    class="emp-tray"
    :class="hasContent ? 'rounded-2xl border border-[var(--color-state-review-edge)] bg-[var(--color-state-review-surface)]/40 p-4 sm:p-5' : ''"
    :aria-labelledby="hasContent ? headingId : undefined"
    :aria-label="hasContent ? undefined : t('employees.file.bundle_drop_label')"
    data-testid="employees-unfiled-tray"
  >
    <header v-if="hasContent" class="mb-4 flex flex-wrap items-start gap-x-4 gap-y-2">
      <div class="min-w-0 flex-1">
        <h2 :id="headingId" class="text-base font-semibold text-ink-900">{{ t('employees.file.tray_title') }}</h2>
        <p class="mt-0.5 text-sm text-ink-600">{{ t('employees.file.tray_body') }}</p>
      </div>
    </header>

    <!-- Bundles being split right now. -->
    <ul v-if="processing.length" class="mb-4 space-y-3">
      <li v-for="bundle in processing" :key="bundle.id" class="rounded-xl bg-white/80 p-3 ring-1 ring-ink-200/70">
        <p class="flex items-center gap-2 text-sm text-ink-700">
          <span class="emp-tray__pulse" aria-hidden="true" />
          <span class="min-w-0 truncate">
            {{ t('employees.file.bundle_processing', { name: bundle.original_name || t('employees.file.bundle_unnamed') }) }}
          </span>
        </p>
        <div class="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5" aria-hidden="true">
          <span v-for="n in skeletonCount(bundle)" :key="n" class="aspect-[3/4] animate-pulse rounded-[0.875rem] bg-ink-100" />
        </div>
        <p v-if="timedOut[bundle.id]" class="mt-2 text-xs text-ink-500">{{ t('employees.file.bundle_slow') }}</p>
      </li>
    </ul>

    <!-- Bundles Formy could not read. -->
    <ul v-if="failedBundles.length" class="mb-4 space-y-2">
      <li v-for="bundle in failedBundles" :key="bundle.id" class="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--color-state-danger-surface)] px-3 py-2 text-sm text-[var(--color-state-danger)]">
        <UIcon name="i-heroicons-exclamation-triangle" class="h-4 w-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 flex-1">{{ t('employees.file.bundle_failed', { name: bundle.original_name || t('employees.file.bundle_unnamed') }) }}</span>
        <UButton size="xs" color="neutral" variant="ghost" :label="t('employees.file.bundle_remove')" :loading="removing === bundle.id" @click="removeBundle(bundle)" />
      </li>
    </ul>

    <!-- Proposed filing, one group per bundle. -->
    <div v-for="group in proposalGroups" :key="group.fileId" class="mb-5">
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <h3 class="min-w-0 flex-1 text-sm font-medium text-ink-800">
          {{ t('employees.file.proposal_from', { name: group.name }) }}
          <span class="ms-1 text-ink-500 tabular-nums">{{ t('employees.file.pages_count', { count: group.entries.length }, group.entries.length) }}</span>
        </h3>
        <UButton
          size="sm"
          icon="i-heroicons-check"
          :label="t('employees.file.confirm_filing')"
          :loading="confirming === group.fileId"
          :disabled="!!confirming"
          data-testid="employees-confirm-filing"
          @click="confirmGroup(group)"
        />
      </div>
      <TransitionGroup tag="ul" :name="motionName" class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        <li v-for="entry in group.entries" :key="entry.page.id" class="space-y-1.5">
          <EmployeesPaperTile
            :page="entry.page"
            proposed
            :caption="entry.item ? `${stationIndex(entry.item)} · ${stationName(entry.item)}` : ''"
            :label="t('employees.file.open_page', { n: entry.page.page_number ?? 1, name: group.name })"
            @open="openLightbox(entry.page)"
          />
          <USelect
            :model-value="entry.item?.id ?? IGNORE"
            :items="targets"
            size="xs"
            class="w-full"
            :aria-label="t('employees.file.move_label', { n: entry.page.page_number ?? 1 })"
            @update:model-value="(value) => move(entry.page, value)"
          />
        </li>
      </TransitionGroup>
    </div>

    <!-- Pages nobody recognised. -->
    <div v-if="unfiled.length" class="mb-5">
      <h3 class="mb-2 text-sm font-medium text-ink-800">
        {{ t('employees.file.unfiled_title') }}
        <span class="ms-1 text-ink-500 tabular-nums">{{ t('employees.file.pages_count', { count: unfiled.length }, unfiled.length) }}</span>
      </h3>
      <TransitionGroup tag="ul" :name="motionName" class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        <li v-for="page in unfiled" :key="page.id" class="space-y-1.5">
          <EmployeesPaperTile
            :page="page"
            :caption="t('employees.file.unrecognised')"
            :label="t('employees.file.open_page', { n: page.page_number ?? 1, name: t('employees.file.tray_title') })"
            @open="openLightbox(page)"
          />
          <USelect
            :model-value="undefined"
            :items="targets"
            :placeholder="t('employees.file.which_station')"
            size="xs"
            class="w-full"
            :aria-label="t('employees.file.move_label', { n: page.page_number ?? 1 })"
            :data-testid="`employees-file-page-${page.id}`"
            @update:model-value="(value) => move(page, value)"
          />
        </li>
      </TransitionGroup>
    </div>

    <EmployeesDropZone
      compact
      :inline="!hasContent"
      :label="t('employees.file.bundle_drop_label')"
      :hint="dropHint"
      :accept="ACCEPT_DOCUMENTS"
      :busy="uploader.busy.value"
      icon="i-heroicons-square-3-stack-3d"
      testid="employees-bundle-upload"
      @files="(picked) => uploadBundle(picked[0])"
    />
    <p v-if="uploader.error.value" class="mt-2 text-sm text-[var(--color-state-danger)]" role="alert">{{ uploader.error.value }}</p>

    <p class="sr-only" aria-live="polite">{{ announcement }}</p>

    <EmployeesPageLightbox
      v-model:open="lightboxOpen"
      :pages="trayPages"
      :start="lightboxStart"
      :title="t('employees.file.tray_title')"
      can-download
      @download-page="downloadPage"
    />
  </section>
</template>

<script setup>
/**
 * Smart filing in the employee file. HR drops one combined scan, Formy
 * splits it and proposes where each page belongs; the proposal is shown here
 * and under the stations ("הצעה"). Accepting it, or moving a page by hand,
 * sends the tile flying from the tray into its station's mark on the spine:
 * the signature interaction of the product.
 */
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { ACCEPT_DOCUMENTS } from '~/lib/employees/file-prep'
import { prefersReducedMotion } from '~/lib/motion/spring'
import EmployeesDropZone from '~/components/employees/console/EmployeesDropZone.vue'
import EmployeesPaperTile from '~/components/employees/console/file/EmployeesPaperTile.vue'
import EmployeesPageLightbox from '~/components/employees/console/file/EmployeesPageLightbox.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { useEmployeesFiles } from '~/composables/employees/useEmployeesFiles'
import { useEmployeesUpload } from '~/composables/employees/useEmployeesUpload'
import { useSmartFilingFlight } from '~/composables/employees/useSmartFilingFlight'

const IGNORE = '__ignore__'
const POLL_MS = 1500
const POLL_LIMIT_MS = 90000

const props = defineProps({
  caseId: { type: [Number, String], required: true },
  items: { type: Array, default: () => [] },
  unfiledPages: { type: Array, default: () => [] },
  bundles: { type: Array, default: () => [] },
  /** (itemId) => the station mark element on the spine. */
  targetFor: { type: Function, default: () => null },
})

const { t, locale } = useI18n()
const alert = useAlert()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const files = useEmployeesFiles()
const uploader = useEmployeesUpload()
const { fly } = useSmartFilingFlight()

const headingId = `emp-tray-${useId()}`
const root = ref(null)
const confirming = ref(null)
const removing = ref(null)
const announcement = ref('')
const lightboxOpen = ref(false)
const lightboxStart = ref(0)
const polling = reactive({})
const timedOut = reactive({})
const timers = new Map()

const motionName = computed(() => (prefersReducedMotion() ? '' : 'emp-tray'))
const unfiled = computed(() => props.unfiledPages ?? [])

const proposalGroups = computed(() => {
  const groups = new Map()
  props.items.forEach((item) => {
    (item.pages ?? []).filter((page) => page.confirmed === false).forEach((page) => {
      const key = page.file_id ?? 'none'
      if (!groups.has(key)) {
        const bundle = props.bundles.find((entry) => entry.id === page.file_id)
        groups.set(key, { fileId: key, name: bundle?.original_name || t('employees.file.bundle_unnamed'), entries: [] })
      }
      groups.get(key).entries.push({ page, item })
    })
  })
  groups.forEach((group) => group.entries.sort((a, b) => (a.page.page_number ?? 0) - (b.page.page_number ?? 0)))
  return Array.from(groups.values())
})

const processing = computed(() => props.bundles.filter((bundle) => bundle.status === 'processing' || polling[bundle.id]))
const failedBundles = computed(() => props.bundles.filter((bundle) => bundle.status === 'failed' && !polling[bundle.id]))
const hasContent = computed(() => processing.value.length + failedBundles.value.length + proposalGroups.value.length + unfiled.value.length > 0)
const trayPages = computed(() => [...proposalGroups.value.flatMap((group) => group.entries.map((entry) => entry.page)), ...unfiled.value])

const targets = computed(() => [
  ...props.items.map((item) => ({ label: `${stationIndex(item)} · ${stationName(item)}`, value: item.id })),
  { label: t('employees.file.not_in_file'), value: IGNORE },
])

const dropHint = computed(() => {
  const progress = uploader.progress.value
  if (progress?.phase === 'preparing' && progress.total) return t('employees.file.preparing_pages', { done: progress.done, total: progress.total })
  if (progress?.phase === 'uploading') return t('employees.file.uploading')
  return t('employees.file.bundle_drop_hint')
})

function stationIndex(item) {
  return item.station?.index ?? item.document_type?.index ?? ''
}

function stationName(item) {
  return item.station?.name ?? item.document_type?.name ?? ''
}

function skeletonCount(bundle) {
  return Math.min(Math.max(Number(bundle.page_count) || 3, 1), 10)
}

function tileFor(pageId) {
  return root.value?.querySelector(`[data-page-id="${pageId}"]`) ?? null
}

function openLightbox(page) {
  lightboxStart.value = Math.max(0, trayPages.value.findIndex((entry) => entry.id === page.id))
  lightboxOpen.value = true
}

function downloadPage(page) {
  files.download(() => employeesApi.files.downloadPage(workspaceId.value, props.caseId, page.id))
}

function failed(error, fallback) {
  alert.error(readableServerMessage(error, { locale: locale.value }) ?? t(fallback))
}

/** Sends a tile's ghost to its station; call before the tile leaves the tray. */
function flyTo(pageId, itemId, delay = 0) {
  const tile = tileFor(pageId)
  const target = itemId != null ? props.targetFor(itemId) : null
  if (!tile || !target) return Promise.resolve()
  return fly(tile.getBoundingClientRect(), tile, target, { delay })
}

function move(page, value) {
  if (value == null) return
  const toItemId = value === IGNORE ? null : value
  const item = props.items.find((entry) => String(entry.id) === String(toItemId))
  const flight = flyTo(page.id, toItemId)
  const before = cache.movePageLocally(props.caseId, page, toItemId)
  const body = toItemId == null ? { ignored: true } : { item_id: toItemId }
  employeesApi.files.movePage(workspaceId.value, props.caseId, page.id, body)
    .then(() => {
      announcement.value = item
        ? t('employees.file.moved_announce', { name: `${stationIndex(item)} · ${stationName(item)}` })
        : t('employees.file.ignored_announce')
      return flight
    })
    .then(() => cache.caseChanged(props.caseId))
    .catch((error) => {
      cache.restoreCase(props.caseId, before)
      failed(error, 'employees.file.move_error')
    })
}

function confirmGroup(group) {
  if (confirming.value) return
  confirming.value = group.fileId
  employeesApi.files.confirm(workspaceId.value, props.caseId, group.fileId, { moves: [] })
    .then(() => {
      const flights = group.entries.map((entry, i) => {
        const flight = flyTo(entry.page.id, entry.item.id, i * 70)
        cache.movePageLocally(props.caseId, entry.page, entry.item.id)
        return flight
      })
      announcement.value = t('employees.file.confirmed_announce', { count: group.entries.length }, group.entries.length)
      return Promise.all(flights)
    })
    .then(() => cache.caseChanged(props.caseId))
    .catch((error) => failed(error, 'employees.file.confirm_error'))
    .finally(() => {
      confirming.value = null
    })
}

function removeBundle(bundle) {
  removing.value = bundle.id
  employeesApi.files.remove(workspaceId.value, props.caseId, bundle.id)
    .then(() => cache.caseChanged(props.caseId))
    .catch((error) => failed(error, 'employees.file.remove_error'))
    .finally(() => {
      removing.value = null
    })
}

function stopPolling(fileId) {
  clearTimeout(timers.get(fileId))
  timers.delete(fileId)
  delete polling[fileId]
}

function poll(fileId) {
  if (timers.has(fileId)) return
  const startedAt = Date.now()
  polling[fileId] = startedAt
  const tick = () => {
    employeesApi.files.get(workspaceId.value, props.caseId, fileId)
      .then((response) => {
        const status = response?.file?.status
        if (status && status !== 'processing') {
          stopPolling(fileId)
          announcement.value = status === 'failed'
            ? t('employees.file.bundle_failed', { name: response.file.original_name || t('employees.file.bundle_unnamed') })
            : t('employees.file.bundle_done', { count: (response.pages ?? []).length }, (response.pages ?? []).length)
          return cache.caseChanged(props.caseId)
        }
        if (Date.now() - startedAt > POLL_LIMIT_MS) {
          timedOut[fileId] = true
          stopPolling(fileId)
          return cache.caseChanged(props.caseId)
        }
        timers.set(fileId, setTimeout(tick, POLL_MS))
        return null
      })
      .catch(() => {
        stopPolling(fileId)
      })
  }
  timers.set(fileId, setTimeout(tick, POLL_MS))
}

function uploadBundle(file) {
  if (!file) return
  uploader.upload(props.caseId, file, { intent: 'bundle' }, { maxPages: 40 })
    .then((response) => {
      const fileId = response?.file?.id
      if (fileId) poll(fileId)
      return cache.caseChanged(props.caseId)
    })
    .catch(() => {})
}

watch(() => props.bundles, (bundles) => {
  bundles
    .filter((bundle) => bundle.status === 'processing' && !timers.has(bundle.id) && !timedOut[bundle.id])
    .forEach((bundle) => poll(bundle.id))
}, { immediate: true })

onBeforeUnmount(() => {
  timers.forEach((timer) => clearTimeout(timer))
  timers.clear()
})

defineExpose({ hasContent })
</script>

<style scoped>
.emp-tray__pulse {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 9999px;
  background: var(--color-brand-500);
  animation: emp-tray-pulse 1.4s var(--ease-out) infinite;
}

@keyframes emp-tray-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}

.emp-tray-enter-active {
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-tray-enter-from {
  opacity: 0;
  transform: scale(0.96);
}

/* The tile's ghost does the travelling; the tile itself leaves at once. */
.emp-tray-leave-active {
  position: absolute;
  opacity: 0;
}

.emp-tray-move {
  transition: transform var(--dur-slow) var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .emp-tray__pulse {
    animation: none;
    opacity: 0.8;
  }
}
</style>
