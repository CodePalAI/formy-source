<template>
  <section
    :id="regionId"
    class="capture"
    :class="{ 'capture--invalid': invalid, 'capture--done': files.length > 0 }"
    tabindex="-1"
    :aria-labelledby="titleId"
    :aria-describedby="describedBy"
  >
    <div class="capture__head">
      <h3
        :id="titleId"
        class="capture__title"
      >
        {{ title }}
      </h3>
      <span
        v-if="files.length"
        class="capture__check"
      >
        <UIcon
          name="i-heroicons-check-circle-20-solid"
          class="size-5"
          aria-hidden="true"
        />
        {{ t('employees.portal.upload.attached') }}
      </span>
    </div>
    <p
      v-if="hint"
      class="capture__hint"
    >
      {{ hint }}
    </p>

    <ul
      v-if="files.length"
      class="capture__files"
    >
      <li
        v-for="file in files"
        :key="file.id"
        class="capture__file"
      >
        <span class="capture__thumb">
          <img
            v-if="thumbFor(file)"
            :src="thumbFor(file)"
            alt=""
            loading="lazy"
            decoding="async"
            @error="dropThumb(file)"
          >
          <UIcon
            v-else
            name="i-heroicons-document-text"
            class="size-7"
            aria-hidden="true"
          />
        </span>
        <span class="capture__meta">
          <span class="capture__name"><bdi>{{ file.original_name }}</bdi></span>
          <span class="capture__info">{{ fileInfo(file) }}</span>
        </span>
        <span
          v-if="!disabled && ownFile(file)"
          class="capture__file-actions"
        >
          <UButton
            color="neutral"
            variant="outline"
            size="lg"
            class="min-h-12"
            :disabled="busy || removing === file.id"
            :label="t('employees.portal.upload.replace')"
            :aria-label="t('employees.portal.upload.replace_named', { name: file.original_name })"
            @click="startReplace(file)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            class="min-h-12"
            :loading="removing === file.id"
            :disabled="busy"
            :label="t('employees.portal.upload.remove')"
            :aria-label="t('employees.portal.upload.remove_named', { name: file.original_name })"
            @click="remove(file)"
          />
        </span>
      </li>
    </ul>

    <ul
      v-if="jobs.length"
      class="capture__jobs"
    >
      <li
        v-for="job in jobs"
        :key="job.id"
        class="capture__job"
        :class="{ 'capture__job--error': job.phase === 'error' }"
      >
        <div class="capture__job-row">
          <span class="capture__name"><bdi>{{ job.name }}</bdi></span>
          <span
            v-if="job.phase !== 'error'"
            class="capture__info"
          >{{ jobText(job) }}</span>
        </div>
        <div
          v-if="job.phase !== 'error'"
          class="capture__bar"
          role="progressbar"
          :aria-label="jobText(job)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="job.phase === 'queued' ? 0 : Math.round(jobPercent(job))"
        >
          <span
            class="capture__bar-fill"
            :style="{ transform: `scaleX(${jobPercent(job) / 100})` }"
          />
        </div>
        <p
          v-else
          class="capture__error"
          role="alert"
        >
          <UIcon
            name="i-heroicons-exclamation-triangle-16-solid"
            class="mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
          <span>{{ job.error }}</span>
        </p>
        <div class="capture__job-actions">
          <UButton
            v-if="job.phase === 'error' && job.retry"
            color="neutral"
            variant="outline"
            size="lg"
            class="min-h-12"
            :label="t('employees.portal.notice.retry')"
            @click="retry(job)"
          />
          <UButton
            v-if="job.phase === 'error' || job.phase === 'queued' || job.phase === 'upload' || job.phase === 'prep'"
            color="neutral"
            variant="ghost"
            size="lg"
            class="min-h-12"
            :label="job.phase === 'error' ? t('employees.portal.upload.dismiss') : t('employees.portal.upload.cancel')"
            @click="cancel(job)"
          />
        </div>
      </li>
    </ul>

    <div
      v-if="showPickers"
      class="capture__pickers"
    >
      <p
        v-if="replacing"
        class="capture__replacing"
      >
        {{ t('employees.portal.upload.replacing', { name: replacing.original_name }) }}
      </p>
      <div class="capture__buttons">
        <UButton
          size="xl"
          :color="cameraFirst ? 'primary' : 'neutral'"
          :variant="cameraFirst ? 'solid' : 'outline'"
          class="capture__button"
          icon="i-heroicons-camera"
          :disabled="disabled"
          :label="files.length && !replacing ? t('employees.portal.upload.camera_more') : t('employees.portal.upload.camera')"
          @click="pick('camera')"
        />
        <UButton
          size="xl"
          :color="cameraFirst ? 'neutral' : 'primary'"
          :variant="cameraFirst ? 'outline' : 'solid'"
          class="capture__button"
          icon="i-heroicons-folder-open"
          :disabled="disabled"
          :label="files.length && !replacing ? t('employees.portal.upload.file_more') : t('employees.portal.upload.file')"
          @click="pick('file')"
        />
      </div>
      <UButton
        v-if="replacing"
        color="neutral"
        variant="link"
        size="lg"
        class="min-h-12 self-start"
        :label="t('employees.portal.upload.cancel_replace')"
        @click="replacing = null"
      />
    </div>

    <input
      ref="cameraInput"
      class="sr-only"
      type="file"
      accept="image/*"
      capture="environment"
      tabindex="-1"
      aria-hidden="true"
      @change="onPicked"
    >
    <input
      ref="fileInput"
      class="sr-only"
      type="file"
      :accept="ACCEPT_DOCUMENTS"
      :multiple="!replacing"
      tabindex="-1"
      aria-hidden="true"
      @change="onPicked"
    >

    <p
      v-if="error"
      :id="errorId"
      class="capture__invalid"
    >
      <UIcon
        name="i-heroicons-exclamation-circle-16-solid"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      {{ error }}
    </p>
    <p
      class="sr-only"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
  </section>
</template>

<script setup>
/**
 * One thing to hand in: a part of a document (the ID card's front, its
 * appendix) or the document as a whole. The camera and the file picker feed
 * the same queue: each file is prepared on the phone (pages drawn and
 * compressed, see file-prep.js), then uploaded with real progress, one at a
 * time so a modest phone keeps up. The server's file list is the truth: a
 * file shows as attached only once the upload answered.
 */
import { computed, inject, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ACCEPT_DOCUMENTS, prepareFile, toFormData } from '~/lib/employees/file-prep'
import { fileSize } from '~/lib/employees/format'

const props = defineProps({
  itemId: { type: [Number, String], required: true },
  part: { type: Object, default: null },
  title: { type: String, required: true },
  hint: { type: String, default: null },
  files: { type: Array, default: () => [] },
  regionId: { type: String, required: true },
  error: { type: String, default: null },
  disabled: { type: Boolean, default: false },
  single: { type: Boolean, default: false },
})

const emit = defineEmits(['uploaded', 'removed', 'busy'])
const { t, locale } = useI18n()
const portal = inject('employeePortal')

const titleId = useId()
const errorId = `${props.regionId}-error`
const cameraInput = ref(null)
const fileInput = ref(null)
const jobs = ref([])
const replacing = ref(null)
const removing = ref(null)
const announcement = ref('')
const previews = ref({})
const brokenThumbs = ref({})
let sequence = 0
let queue = Promise.resolve()

const invalid = computed(() => Boolean(props.error))
const describedBy = computed(() => (props.error ? errorId : null))
const busy = computed(() => jobs.value.some(job => job.phase !== 'error'))
const cameraFirst = computed(() => (props.part?.capture ?? 'camera') !== 'file')
const showPickers = computed(() => !props.disabled && (!props.files.length || !props.single || replacing.value))

watch(busy, value => emit('busy', value))

function say(message) {
  announcement.value = ''
  requestAnimationFrame(() => {
    announcement.value = message
  })
}

// A one-file bundle that had pages filed here belongs to the whole case:
// removing or replacing it from one item would pull pages from others.
function ownFile(file) {
  return file.item_id === undefined || String(file.item_id) === String(props.itemId)
}

function thumbFor(file) {
  if (brokenThumbs.value[file.id]) return previews.value[file.id] ?? null
  return previews.value[file.id] ?? file.thumb_url ?? null
}

function dropThumb(file) {
  brokenThumbs.value = { ...brokenThumbs.value, [file.id]: true }
}

function fileInfo(file) {
  const parts = []
  if (file.page_count > 1) parts.push(t('employees.portal.upload.pages', { count: file.page_count }, file.page_count))
  if (file.size) parts.push(fileSize(file.size, locale.value))
  return parts.join(' · ')
}

function jobPercent(job) {
  if (job.phase === 'prep') {
    return job.total ? (job.done / job.total) * 30 : 4
  }
  if (job.phase === 'upload') return 30 + (job.fraction ?? 0) * 70
  return 0
}

function jobText(job) {
  if (job.phase === 'queued') return t('employees.portal.upload.queued')
  if (job.phase === 'prep') {
    return job.total > 1
      ? t('employees.portal.upload.preparing_pages', { done: job.done, total: job.total })
      : t('employees.portal.upload.preparing')
  }
  return t('employees.portal.upload.uploading', { percent: Math.round((job.fraction ?? 0) * 100) })
}

function prepErrorText(error) {
  const code = error?.code
  if (['unsupported', 'too_large', 'encrypted', 'unreadable'].includes(code)) {
    return t(`employees.portal.upload.errors.${code}`)
  }
  return t('employees.portal.upload.errors.unreadable')
}

function pick(kind) {
  if (props.disabled) return
  const input = kind === 'camera' ? cameraInput.value : fileInput.value
  if (!input) return
  input.value = ''
  input.click()
}

function startReplace(file) {
  replacing.value = file
}

function onPicked(event) {
  const picked = Array.from(event.target.files ?? [])
  event.target.value = ''
  if (!picked.length) return
  const replaces = replacing.value
  replacing.value = null
  picked.forEach((file, index) => enqueue(file, index === 0 ? replaces : null))
}

function enqueue(file, replaces) {
  const job = {
    id: ++sequence,
    name: file.name || t('employees.portal.upload.photo_name'),
    source: file,
    replaces,
    phase: 'queued',
    done: 0,
    total: 0,
    fraction: 0,
    prep: null,
    controller: null,
    error: null,
    retry: false,
  }
  jobs.value = [...jobs.value, job]
  queue = queue.then(() => run(job.id))
}

function patch(id, changes) {
  jobs.value = jobs.value.map(job => (job.id === id ? { ...job, ...changes } : job))
}

function find(id) {
  return jobs.value.find(job => job.id === id)
}

function fail(id, message, retry = true) {
  patch(id, { phase: 'error', error: message, retry, controller: null })
}

// A retry after a failed upload reuses the pages already drawn.
function prepare(job, signal) {
  if (job.prep) return Promise.resolve(job.prep)
  patch(job.id, { phase: 'prep', done: 0, total: 0 })
  say(t('employees.portal.upload.preparing'))
  return prepareFile(job.source, {
    signal,
    onProgress: ({ done, total }) => patch(job.id, { done, total }),
  })
}

function run(id) {
  const job = find(id)
  if (!job || job.phase === 'error') return Promise.resolve()
  const controller = new AbortController()
  patch(id, { controller })

  return prepare(job, controller.signal)
    .then((prep) => {
      if (prep.tooManyPages) {
        fail(id, t('employees.portal.upload.errors.too_many_pages', { count: prep.pageCount }), false)
        return null
      }
      patch(id, { prep, phase: 'upload', fraction: 0 })
      say(t('employees.portal.upload.uploading_short'))
      const form = toFormData(prep, { intent: 'item', item_id: props.itemId, part_key: props.part?.key ?? null })
      return portal.uploadItem(props.itemId, form, ({ fraction }) => patch(id, { fraction }), controller.signal)
        .then(result => finish(id, prep, result))
    })
    .catch((error) => {
      if (error?.code === 'aborted' || error?.name === 'AbortError') return
      if (error?.code) {
        fail(id, prepErrorText(error), false)
        return
      }
      if (portal.fatal(error)) return
      const status = portal.status(error)
      fail(id, portal.errorText(error, 'employees.portal.upload.errors.failed'), !status || status === 429 || status >= 500)
    })
}

function finish(id, prep, result) {
  const job = find(id)
  const file = result?.file
  if (!file) {
    fail(id, t('employees.portal.upload.errors.failed'))
    return
  }
  const thumb = file.thumb_url ?? result?.pages?.[0]?.thumb_url ?? null
  const blob = prep?.pages?.[0]?.blob
  if (blob && typeof URL !== 'undefined') {
    previews.value = { ...previews.value, [file.id]: URL.createObjectURL(blob) }
  }
  jobs.value = jobs.value.filter(entry => entry.id !== id)
  emit('uploaded', { file: { ...file, thumb_url: thumb, part_key: file.part_key ?? props.part?.key ?? null }, pages: result.pages ?? [] })
  say(t('employees.portal.upload.done', { name: file.original_name ?? job?.name ?? '' }))
  if (job?.replaces) {
    return portal.removeFile(job.replaces.id)
      .then(() => emit('removed', job.replaces.id))
      .catch(() => {})
  }
}

function retry(job) {
  patch(job.id, { phase: 'queued', error: null, retry: false })
  queue = queue.then(() => run(job.id))
}

function cancel(job) {
  job.controller?.abort()
  jobs.value = jobs.value.filter(entry => entry.id !== job.id)
}

function remove(file) {
  if (removing.value) return
  removing.value = file.id
  portal.removeFile(file.id)
    .then(() => {
      emit('removed', file.id)
      say(t('employees.portal.upload.removed', { name: file.original_name }))
    })
    .catch((error) => {
      if (portal.fatal(error)) return
      say(portal.errorText(error, 'employees.portal.upload.errors.remove_failed'))
    })
    .finally(() => {
      removing.value = null
    })
}

onBeforeUnmount(() => {
  jobs.value.forEach(job => job.controller?.abort())
  Object.values(previews.value).forEach(url => URL.revokeObjectURL(url))
})
</script>

<style scoped>
.capture {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-xl);
  background: var(--color-surface);
  scroll-margin-block: 96px;
}

.capture:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.capture--invalid {
  border-color: var(--color-state-danger);
}

.capture__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
}

.capture__title {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.capture__check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-state-done);
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
}

.capture__hint {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.capture__files,
.capture__jobs {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.capture__file {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px 12px;
}

.capture__thumb {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 56px;
  block-size: 72px;
  overflow: hidden;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-sm);
  background: var(--color-surface-sunken);
  color: var(--color-ink-500);
}

.capture__thumb img {
  inline-size: 100%;
  block-size: 100%;
  object-fit: cover;
}

.capture__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}

.capture__name {
  overflow: hidden;
  color: var(--color-ink-900);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.capture__info {
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.capture__file-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  grid-column: 1 / -1;
}

.capture__job {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: var(--radius-lg);
  background: var(--color-surface-sunken);
}

.capture__job--error {
  background: var(--color-state-danger-surface);
}

.capture__job-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  min-inline-size: 0;
}

.capture__bar {
  position: relative;
  block-size: 6px;
  overflow: hidden;
  border-radius: var(--radius-full);
  background: var(--color-ink-200);
}

.capture__bar-fill {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--color-brand-500);
  transform-origin: right;
  transition: transform 200ms linear;
}

.capture__bar-fill:dir(ltr) {
  transform-origin: left;
}

.capture__error {
  display: flex;
  gap: 8px;
  margin: 0;
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

.capture__job-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.capture__job-actions:empty {
  display: none;
}

.capture__pickers {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.capture__replacing {
  margin: 0;
  color: var(--color-ink-700);
  font-size: var(--text-base);
}

.capture__buttons {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
  gap: 10px;
}

.capture__button {
  justify-content: center;
  min-block-size: 52px;
  border-radius: var(--radius-lg);
  font-weight: var(--weight-semibold);
}

.capture__invalid {
  display: flex;
  gap: 6px;
  margin: 0;
  color: var(--color-state-danger);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}

@media (forced-colors: active) {
  .capture__bar-fill {
    background: Highlight;
  }
}
</style>
