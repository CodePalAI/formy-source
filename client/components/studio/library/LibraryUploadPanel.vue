<template>
  <!--
    The first screen of an empty library: one invitation to bring the archive
    in, the facts that decide whether a file will be taken, and a drop target
    the size of the card. Once anything is sent it becomes the ordinary panel.
  -->
  <section
    v-if="hero && !rows.length"
    class="studio-hero relative overflow-hidden rounded-2xl border bg-white transition-[border-color,background-color] duration-150"
    :class="dragging ? 'border-dashed border-brand-500 bg-brand-50/40' : 'border-ink-200/70'"
    aria-labelledby="studio-empty-title"
    data-testid="studio-empty"
    @dragenter.prevent.stop="dragging = true"
    @dragover.prevent.stop="dragging = true"
    @dragleave.prevent.stop="onDragLeave"
    @drop.prevent.stop="onDrop"
  >
    <div class="px-6 py-10 sm:px-10 lg:py-12">
      <div class="min-w-0">
        <h2 id="studio-empty-title" class="text-2xl font-semibold leading-tight text-ink-900">{{ t('studio.empty.title') }}</h2>
        <p class="mt-2.5 max-w-xl text-[0.9375rem] leading-7 text-ink-600">{{ t('studio.empty.body') }}</p>

        <div class="mt-6 flex flex-wrap items-center gap-2.5">
          <!-- The same order and the same one filled action as the upload panel later -->
          <UButton
            color="primary"
            size="xl"
            icon="i-heroicons-document-plus"
            class="rounded-xl px-5"
            :label="t('studio.upload.choose_files')"
            data-testid="studio-empty-choose-files"
            @click="filesInput?.click()"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="xl"
            icon="i-heroicons-folder-plus"
            class="rounded-xl"
            :label="t('studio.upload.choose_folder')"
            data-testid="studio-empty-choose-folder"
            @click="folderInput?.click()"
          />
        </div>

        <ul class="mt-6 flex flex-col gap-2 text-sm text-ink-700 sm:flex-row sm:flex-wrap sm:gap-x-6" :aria-label="t('studio.empty.facts')">
          <li class="inline-flex items-center gap-2">
            <UIcon name="i-heroicons-document-text" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            {{ t('studio.empty.formats') }}
            <span class="inline-flex items-center gap-1" dir="ltr">
              <span
                v-for="format in FORMAT_TOKENS"
                :key="format"
                class="rounded-md bg-ink-50 px-1.5 py-0.5 text-xs font-semibold text-ink-800 ring-1 ring-inset ring-ink-200"
              >{{ format }}</span>
            </span>
          </li>
          <li class="inline-flex items-center gap-2">
            <UIcon name="i-heroicons-scale" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            {{ t('studio.empty.limit') }}
          </li>
          <li class="inline-flex items-center gap-2">
            <UIcon name="i-heroicons-folder-open" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            {{ t('studio.empty.folders') }}
          </li>
        </ul>
      </div>

    </div>

    <input
      ref="filesInput"
      type="file"
      multiple
      :accept="STUDIO_ACCEPT"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-testid="studio-upload-input"
      @change="onPick"
    >
    <input
      ref="folderInput"
      type="file"
      multiple
      webkitdirectory
      directory
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onPick"
    >
  </section>

  <section
    v-else
    class="rounded-2xl border border-ink-200/70 bg-white"
    aria-labelledby="studio-upload-title"
    data-testid="studio-upload"
  >
    <div class="flex items-center justify-between gap-3 px-4 pt-3.5 sm:px-5">
      <h2 id="studio-upload-title" class="text-sm font-semibold text-ink-900">
        {{ t('studio.upload.title') }}
      </h2>
      <UButton
        v-if="closable"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-x-mark"
        :aria-label="t('studio.upload.close')"
        :disabled="busy"
        @click="emit('close')"
      />
    </div>

    <div class="flex flex-col gap-4 p-4 sm:p-5">
      <div
        v-if="!busy"
        class="relative flex rounded-xl border border-dashed px-5 transition-[border-color,background-color] duration-150"
        :class="[
          dragging ? 'border-brand-500 bg-brand-50' : 'border-ink-300 bg-ink-50/70',
          rows.length
            ? 'flex-wrap items-center justify-between gap-3 py-3 text-start'
            : 'flex-col items-center justify-center py-9 text-center',
        ]"
        data-testid="studio-upload-dropzone"
        @dragenter.prevent.stop="dragging = true"
        @dragover.prevent.stop="dragging = true"
        @dragleave.prevent.stop="onDragLeave"
        @drop.prevent.stop="onDrop"
      >
        <span v-if="!rows.length" class="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-600 shadow-xs ring-1 ring-ink-200" aria-hidden="true">
          <UIcon name="i-heroicons-arrow-up-tray" class="h-5 w-5" />
        </span>
        <p class="text-sm font-semibold text-ink-900" :class="rows.length ? 'flex items-center gap-2' : 'mt-3'">
          <UIcon v-if="rows.length" name="i-heroicons-arrow-up-tray" class="h-4 w-4 text-brand-600" aria-hidden="true" />
          {{ t('studio.upload.drop_title') }}
        </p>
        <p v-if="!rows.length" class="mt-1 max-w-md text-xs leading-5 text-ink-600">{{ t('studio.upload.drop_hint') }}</p>

        <div class="flex flex-wrap items-center justify-center gap-2" :class="rows.length ? '' : 'mt-4'">
          <UButton
            color="primary"
            icon="i-heroicons-document-plus"
            :label="t('studio.upload.choose_files')"
            data-testid="studio-upload-choose-files"
            @click="filesInput?.click()"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-folder-plus"
            :label="t('studio.upload.choose_folder')"
            data-testid="studio-upload-choose-folder"
            @click="folderInput?.click()"
          />
        </div>

        <input
          ref="filesInput"
          type="file"
          multiple
          :accept="STUDIO_ACCEPT"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          data-testid="studio-upload-input"
          @change="onPick"
        >
        <input
          ref="folderInput"
          type="file"
          multiple
          webkitdirectory
          directory
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          @change="onPick"
        >
      </div>

      <div v-if="rows.length" class="flex flex-col gap-3" data-testid="studio-upload-progress">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p class="text-sm font-semibold text-ink-900" role="status">
            {{ headline }}
          </p>
          <p class="text-xs tabular-nums text-ink-500">
            {{ t('studio.upload.counted', { done: settled, total }) }}
          </p>
        </div>

        <UProgress
          :model-value="progress"
          :color="counts.failed && !busy ? 'warning' : 'primary'"
          size="sm"
          :aria-label="t('studio.upload.counted', { done: settled, total })"
        />

        <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span v-if="counts.added" class="inline-flex items-center gap-1 font-medium text-emerald-800">
            <UIcon name="i-heroicons-check-circle-solid" class="h-4 w-4 text-emerald-600" aria-hidden="true" />
            {{ t('studio.upload.added', { count: counts.added }, counts.added) }}
          </span>
          <span v-if="counts.failed" class="inline-flex items-center gap-1 font-medium text-red-700" data-testid="studio-upload-failed-count">
            <UIcon name="i-heroicons-x-circle-solid" class="h-4 w-4 text-red-600" aria-hidden="true" />
            {{ t('studio.upload.failed', { count: counts.failed }, counts.failed) }}
          </span>
          <span v-if="skippedSystem" class="text-ink-500">
            {{ t('studio.upload.skipped_system', { count: skippedSystem }, skippedSystem) }}
          </span>

          <div v-if="counts.failed && !busy" class="ms-auto inline-flex rounded-lg bg-ink-50 p-0.5 ring-1 ring-inset ring-ink-200">
            <button
              v-for="option in listFilters"
              :key="option.value"
              type="button"
              class="rounded-md px-2 py-1 text-xs font-medium t-fast"
              :class="listFilter === option.value ? 'bg-white text-ink-900 shadow-xs' : 'text-ink-600 hover:text-ink-900'"
              :aria-pressed="listFilter === option.value"
              @click="listFilter = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <ul
          class="studio-upload-list flex max-h-72 flex-col overflow-y-auto rounded-xl border border-ink-100"
          :aria-label="t('studio.upload.list_label')"
        >
          <li
            v-for="row in visibleRows"
            :key="row.key"
            class="flex items-start gap-2.5 border-b border-ink-100 px-3 py-2 last:border-b-0"
            :data-status="row.status"
          >
            <UIcon
              :name="statusIcon(row.status)"
              class="mt-0.5 h-4 w-4 shrink-0"
              :class="[statusTone(row.status), row.status === 'uploading' ? 'motion-safe:animate-spin' : '']"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm text-ink-900" dir="auto" :title="row.name">{{ displayFilename(row.name) }}</span>
              <span v-if="row.path" class="block truncate text-xs text-ink-500" dir="auto" :title="displayFilename(row.path)">{{ displayFilename(row.path) }}</span>
              <span v-if="row.error" class="mt-0.5 block text-xs text-red-700">{{ row.error }}</span>
            </span>
            <span class="shrink-0 text-xs font-medium" :class="statusTone(row.status)">
              {{ t(`studio.upload.status.${row.status}`) }}
            </span>
          </li>
        </ul>

        <p v-if="counts.added && !busy" class="flex items-start gap-1.5 text-xs leading-5 text-ink-600">
          <UIcon name="i-heroicons-magnifying-glass" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
          {{ t('studio.upload.inspecting_note') }}
        </p>
        <p v-if="overflow" class="text-xs leading-5 text-amber-800">
          {{ t('studio.upload.overflow', { max: STUDIO_MAX_FILES }) }}
        </p>
        <p v-if="error" class="text-sm text-red-700" role="alert">
          {{ error }}
        </p>
      </div>

      <div v-if="rows.length" class="flex flex-wrap items-center justify-end gap-2">
        <UButton
          v-if="busy"
          color="neutral"
          variant="outline"
          icon="i-heroicons-pause"
          :label="t('studio.upload.stop')"
          data-testid="studio-upload-stop"
          @click="stop"
        />
        <UButton
          v-if="!busy && retryable.length"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path"
          :label="t('studio.upload.retry')"
          data-testid="studio-upload-retry"
          @click="retry(workspaceId)"
        />
        <UButton
          v-if="!busy"
          color="neutral"
          variant="ghost"
          :label="t('studio.upload.close')"
          @click="finish"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * Uploading an archive into the library: a drop target for files or whole
 * folders, then one honest row per file until every row has ended.
 *
 * The page forwards drops made anywhere on it through `startEntries`, so the
 * person dragging a folder in does not have to aim for this box.
 */
import { computed, ref } from 'vue'
import { useStudioUpload } from '~/composables/studio/useStudioUpload'
import { entriesFromDrop, entriesFromFileList, STUDIO_ACCEPT, STUDIO_MAX_FILES } from '~/lib/studio/upload'
import { displayFilename } from '~/lib/studio/format'

const props = defineProps({
  workspaceId: { type: [String, Number], default: null },
  closable: { type: Boolean, default: true },
  /** The empty library's first screen rather than the ordinary panel. */
  hero: { type: Boolean, default: false },
})

const emit = defineEmits(['close', 'changed', 'started'])

/** File-type names are the same in every language, so they are not translated. */
const FORMAT_TOKENS = ['PDF', 'DOC', 'DOCX']

const { t } = useI18n()

const {
  rows, state, error, busy, counts, total, settled, progress, retryable, skippedSystem, overflow,
  start, retry, stop, reset,
} = useStudioUpload({ onBatchSettled: () => emit('changed') })

const dragging = ref(false)
const filesInput = ref(null)
const folderInput = ref(null)
const listFilter = ref('all')

const listFilters = computed(() => [
  { value: 'all', label: t('studio.upload.show_all') },
  { value: 'failed', label: t('studio.upload.show_failed') },
])

const visibleRows = computed(() => (listFilter.value === 'failed'
  ? rows.value.filter(row => row.status === 'failed')
  : rows.value))

const headline = computed(() => {
  if (busy.value) return t('studio.upload.working')
  if (state.value === 'stopped') return t('studio.upload.stopped')
  return t('studio.upload.done')
})

function statusIcon(status) {
  return {
    waiting: 'i-heroicons-clock',
    uploading: 'i-heroicons-arrow-path',
    added: 'i-heroicons-check-circle-solid',
    failed: 'i-heroicons-x-circle-solid',
    cancelled: 'i-heroicons-minus-circle',
  }[status] ?? 'i-heroicons-clock'
}

function statusTone(status) {
  return {
    waiting: 'text-ink-500',
    uploading: 'text-brand-600',
    added: 'text-emerald-700',
    failed: 'text-red-700',
    cancelled: 'text-ink-500',
  }[status] ?? 'text-ink-500'
}

function startEntries(entries) {
  if (!props.workspaceId || !entries?.length || busy.value) return
  listFilter.value = 'all'
  // The page keeps this panel open from here on, even once the library is no
  // longer empty: closing it would stop the batches still to be sent.
  emit('started')
  start(props.workspaceId, entries)
}

function onPick(event) {
  startEntries(entriesFromFileList(event.target?.files))
  if (event.target) event.target.value = ''
}

function onDragLeave(event) {
  if (!event.currentTarget?.contains(event.relatedTarget)) dragging.value = false
}

function onDrop(event) {
  dragging.value = false
  entriesFromDrop(event.dataTransfer).then(startEntries)
}

function finish() {
  reset()
  emit('close')
}

defineExpose({ startEntries, busy })
</script>

<style scoped>
.studio-upload-list > li {
  content-visibility: auto;
  contain-intrinsic-size: auto 3rem;
}
</style>
