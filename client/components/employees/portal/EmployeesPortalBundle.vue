<template>
  <article
    ref="root"
    class="bundle"
  >
    <header class="bundle__head">
      <button
        type="button"
        class="bundle__back t-fast"
        :disabled="busy"
        @click="leave"
      >
        <UIcon
          name="i-heroicons-chevron-right-20-solid"
          class="size-5 ltr:rotate-180"
          aria-hidden="true"
        />
        {{ t('employees.portal.step.back') }}
      </button>
      <h1
        ref="heading"
        class="bundle__title"
        tabindex="-1"
        data-portal-heading
      >
        {{ headingText }}
      </h1>
      <p class="bundle__lead">
        {{ lead }}
      </p>
    </header>

    <!-- 1. Choose the file(s) -->
    <section
      v-if="phase === 'pick'"
      class="bundle__body"
    >
      <p
        v-if="uploadError"
        class="bundle__failure"
        role="alert"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-16-solid"
          class="mt-0.5 size-5 shrink-0"
          aria-hidden="true"
        />
        {{ uploadError }}
      </p>

      <ul
        v-if="picked.length"
        class="picked"
        :aria-label="t('employees.portal.bundle.picked_title')"
      >
        <li
          v-for="entry in picked"
          :key="entry.id"
          class="picked__row"
        >
          <UIcon
            :name="entry.file.type === 'application/pdf' ? 'i-heroicons-document-text' : 'i-heroicons-photo'"
            class="size-6 shrink-0 text-ink-500"
            aria-hidden="true"
          />
          <span class="picked__meta">
            <span class="picked__name"><bdi>{{ entry.name }}</bdi></span>
            <span class="picked__size">{{ fileSize(entry.file.size, locale) }}</span>
          </span>
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            class="min-h-12 min-w-12 justify-center"
            icon="i-heroicons-x-mark-20-solid"
            :aria-label="t('employees.portal.bundle.remove_named', { name: entry.name })"
            @click="unpick(entry)"
          />
        </li>
      </ul>

      <div class="bundle__pickers">
        <UButton
          size="xl"
          :color="picked.length ? 'neutral' : 'primary'"
          :variant="picked.length ? 'outline' : 'solid'"
          class="bundle__pick"
          icon="i-heroicons-folder-open"
          :label="picked.length ? t('employees.portal.bundle.pick_more') : t('employees.portal.bundle.pick_file')"
          @click="pick('file')"
        />
        <UButton
          size="xl"
          color="neutral"
          variant="outline"
          class="bundle__pick"
          icon="i-heroicons-camera"
          :label="t('employees.portal.bundle.pick_camera')"
          @click="pick('camera')"
        />
      </div>
      <p class="bundle__note">
        {{ t('employees.portal.bundle.privacy') }}
      </p>

      <input
        ref="fileInput"
        class="sr-only"
        type="file"
        :accept="BUNDLE_ACCEPT"
        multiple
        tabindex="-1"
        aria-hidden="true"
        @change="onPicked"
      >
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

      <EmployeesPortalActionBar>
        <UButton
          block
          size="xl"
          color="primary"
          class="portal-cta"
          :disabled="!picked.length && !fileIds.length"
          :label="t('employees.portal.bundle.start')"
          @click="start"
        />
      </EmployeesPortalActionBar>
    </section>

    <!-- 2. Prepare and upload -->
    <section
      v-else-if="phase === 'upload'"
      class="bundle__body"
    >
      <div class="progress-card">
        <p class="progress-card__text">
          {{ uploadText }}
        </p>
        <div
          class="progress-card__bar"
          role="progressbar"
          :aria-label="uploadText"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(uploadPercent)"
        >
          <span
            class="progress-card__fill"
            :style="{ transform: `scaleX(${uploadPercent / 100})` }"
          />
        </div>
      </div>
      <EmployeesPortalActionBar>
        <UButton
          block
          size="xl"
          color="neutral"
          variant="outline"
          class="portal-cta"
          :label="t('employees.portal.upload.cancel')"
          @click="cancelUpload"
        />
      </EmployeesPortalActionBar>
    </section>

    <!-- 3. Formy splits and files -->
    <section
      v-else-if="phase === 'filing'"
      class="bundle__body"
      aria-busy="true"
    >
      <ul
        class="pile"
        :aria-label="t('employees.portal.bundle.found', { count: pages.length }, pages.length)"
      >
        <li
          v-for="page in pages"
          :key="page.id"
          class="pile__tile"
        >
          <span
            class="thumb"
            data-flip
            :data-page-id="page.id"
          >
            <img
              v-if="page.thumb_url"
              :src="page.thumb_url"
              :alt="t('employees.portal.bundle.page', { number: page.page_number })"
              decoding="async"
            >
            <span
              v-else
              class="thumb__number"
            >{{ page.page_number }}</span>
          </span>
        </li>
        <li
          v-for="n in placeholderCount"
          :key="`ph-${n}`"
          class="pile__tile pile__tile--placeholder"
          aria-hidden="true"
        >
          <span class="thumb" />
        </li>
      </ul>
      <div
        v-if="slow"
        class="bundle__slow"
      >
        <p>{{ t('employees.portal.bundle.slow') }}</p>
        <UButton
          size="lg"
          color="neutral"
          variant="outline"
          class="min-h-12"
          :label="t('employees.portal.bundle.wait_more')"
          @click="resumePolling"
        />
      </div>
      <EmployeesPortalActionBar>
        <UButton
          block
          size="xl"
          color="neutral"
          variant="outline"
          class="portal-cta"
          :label="t('employees.portal.bundle.later')"
          @click="leave"
        />
      </EmployeesPortalActionBar>
    </section>

    <!-- The file could not be read -->
    <section
      v-else-if="phase === 'failed'"
      class="bundle__body"
    >
      <p
        class="bundle__failure"
        role="alert"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-16-solid"
          class="mt-0.5 size-5 shrink-0"
          aria-hidden="true"
        />
        {{ t('employees.portal.bundle.failed') }}
      </p>
      <EmployeesPortalActionBar>
        <UButton
          block
          size="xl"
          color="primary"
          class="portal-cta"
          :label="t('employees.portal.bundle.try_other')"
          @click="restart"
        />
      </EmployeesPortalActionBar>
    </section>

    <!-- 4. The proposal: check and confirm -->
    <section
      v-else-if="phase === 'review'"
      class="bundle__body"
    >
      <div
        v-if="stillProcessing"
        class="bundle__slow"
      >
        <p>{{ t('employees.portal.bundle.partial', { count: stillProcessing }, stillProcessing) }}</p>
        <UButton
          size="lg"
          color="neutral"
          variant="outline"
          class="min-h-12"
          :label="t('employees.portal.bundle.wait_more')"
          @click="resumePolling"
        />
      </div>

      <section
        v-for="(group, groupIndex) in groups.filed"
        :key="group.item.id"
        class="group"
        :aria-labelledby="`${uid}-g-${group.item.id}`"
      >
        <h2
          :id="`${uid}-g-${group.item.id}`"
          class="group__title"
        >
          <EmployeesStation
            :index="group.item.station?.index ?? ''"
            state="submitted"
            size="sm"
          />
          <span class="group__name">{{ group.item.station?.name }}</span>
          <span class="group__count">{{ t('employees.portal.bundle.pages_count', { count: group.pages.length }, group.pages.length) }}</span>
        </h2>
        <ul class="tiles">
          <li
            v-for="page in group.pages"
            :key="page.id"
            class="tile"
          >
            <span
              class="thumb thumb--large"
              data-flip
              :data-page-id="page.id"
            >
              <img
                v-if="page.thumb_url"
                :src="page.thumb_url"
                :alt="pageLabel(page)"
                decoding="async"
              >
              <span
                v-else
                class="thumb__number"
              >{{ page.page_number }}</span>
            </span>
            <span
              class="tile__caption"
              aria-hidden="true"
            >{{ pageLabel(page) }}</span>
            <label
              :for="selectId(page)"
              class="tile__label"
              :style="{ '--i': groupIndex }"
            >{{ t('employees.portal.bundle.move') }}<span class="sr-only">, {{ pageLabel(page) }}</span></label>
            <select
              :id="selectId(page)"
              class="tile__select"
              :value="assigned[page.id] ?? ''"
              :disabled="busy"
              @change="move(page, $event.target.value)"
            >
              <option
                v-for="target in targets"
                :key="target.id"
                :value="String(target.id)"
              >
                {{ target.station?.name }}
              </option>
              <option value="">
                {{ t('employees.portal.bundle.unassigned') }}
              </option>
            </select>
          </li>
        </ul>
      </section>

      <section
        v-if="groups.unfiled.length"
        class="group group--unfiled"
        :aria-labelledby="`${uid}-g-unfiled`"
      >
        <h2
          :id="`${uid}-g-unfiled`"
          class="group__title"
        >
          <UIcon
            name="i-heroicons-question-mark-circle-20-solid"
            class="size-6 shrink-0"
            aria-hidden="true"
          />
          <span class="group__name">{{ t('employees.portal.bundle.unfiled_title') }}</span>
        </h2>
        <p class="group__hint">
          {{ t('employees.portal.bundle.unfiled_hint') }}
        </p>
        <ul class="tiles">
          <li
            v-for="page in groups.unfiled"
            :key="page.id"
            class="tile"
          >
            <span
              class="thumb thumb--large"
              data-flip
              :data-page-id="page.id"
            >
              <img
                v-if="page.thumb_url"
                :src="page.thumb_url"
                :alt="pageLabel(page)"
                decoding="async"
              >
              <span
                v-else
                class="thumb__number"
              >{{ page.page_number }}</span>
            </span>
            <span
              class="tile__caption"
              aria-hidden="true"
            >{{ pageLabel(page) }}</span>
            <label
              :for="selectId(page)"
              class="tile__label"
            >{{ t('employees.portal.bundle.belongs') }}<span class="sr-only">, {{ pageLabel(page) }}</span></label>
            <select
              :id="selectId(page)"
              class="tile__select"
              :value="assigned[page.id] ?? ''"
              :disabled="busy"
              @change="move(page, $event.target.value)"
            >
              <option value="">
                {{ t('employees.portal.bundle.unassigned') }}
              </option>
              <option
                v-for="target in targets"
                :key="target.id"
                :value="String(target.id)"
              >
                {{ target.station?.name }}
              </option>
            </select>
          </li>
        </ul>
      </section>

      <p
        v-if="missingNames.length"
        class="bundle__note"
      >
        {{ t('employees.portal.bundle.not_found', { names: missingNames.join(', ') }) }}
      </p>

      <p
        v-if="failure"
        class="bundle__failure"
        role="alert"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-16-solid"
          class="mt-0.5 size-5 shrink-0"
          aria-hidden="true"
        />
        {{ failure }}
      </p>

      <EmployeesPortalActionBar>
        <p
          v-if="groups.unfiled.length"
          class="bar-note"
        >
          {{ t('employees.portal.bundle.unfiled_warning', { count: groups.unfiled.length }, groups.unfiled.length) }}
        </p>
        <UButton
          block
          size="xl"
          color="primary"
          class="portal-cta"
          :loading="busy"
          :disabled="!confirmable.length"
          :label="t('employees.portal.bundle.confirm')"
          @click="confirm"
        />
      </EmployeesPortalActionBar>
    </section>

    <p
      class="sr-only"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
  </article>
</template>

<script setup>
/**
 * "I have everything in one file": the hire uploads one PDF (or a few
 * photos), Formy splits it into pages and proposes where each belongs, and
 * the hire checks the proposal before anything is filed. The reveal is the
 * point: the pages appear as a pile while Formy works, then each one travels
 * into its station's group (FLIP, staggered, critically damped). Moving a
 * page to another station travels the same way. Nothing is filed until
 * "אישור ושליחה"; a bundle left half way is offered again from the route.
 */
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesPortalActionBar from '~/components/employees/portal/EmployeesPortalActionBar.vue'
import { prepareFile, toFormData } from '~/lib/employees/file-prep'
import { fileSize } from '~/lib/employees/format'
import { flipFrom, prefersReducedMotion } from '~/lib/motion/spring'

const props = defineProps({
  items: { type: Array, default: () => [] },
  pending: { type: Array, default: () => [] },
})

const emit = defineEmits(['back', 'confirmed', 'refreshed', 'settled'])
const { t, locale } = useI18n()
const portal = inject('employeePortal')

const BUNDLE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,application/pdf,image/*'
const POLL_EVERY = 1500
const POLL_FOR = 90_000
const STAGGER = 30
const STAGGER_CAP = 360

const uid = useId()
const root = ref(null)
const heading = ref(null)
const fileInput = ref(null)
const cameraInput = ref(null)

const phase = ref('pick')
const picked = ref([])
const fileIds = ref([])
const results = ref({})
const assigned = ref({})
const upload = ref({ index: 0, total: 0, name: '', stage: 'prep', done: 0, pages: 0, fraction: 0 })
const uploadError = ref(null)
const failure = ref(null)
const busy = ref(false)
const slow = ref(false)
const announcement = ref('')
let sequence = 0
let controller = null
let pollTimer = null
let pollStarted = 0
let flips = []
let stopped = false

const targets = computed(() => props.items.filter(item => ['upload', 'pension'].includes(item.kind) && item.state !== 'approved'))
const targetIds = computed(() => new Set(targets.value.map(item => String(item.id))))

const headingText = computed(() => {
  if (phase.value === 'filing') return t('employees.portal.bundle.filing_title')
  if (phase.value === 'review') return t('employees.portal.bundle.review_title')
  return t('employees.portal.bundle.title')
})

const lead = computed(() => {
  if (phase.value === 'filing') return t('employees.portal.bundle.filing_lead')
  if (phase.value === 'review') return t('employees.portal.bundle.review_lead')
  return t('employees.portal.bundle.lead')
})

const pages = computed(() => fileIds.value.flatMap((id) => {
  const result = results.value[id]
  return (result?.pages ?? [])
    .slice()
    .sort((a, b) => a.page_number - b.page_number)
    .map(page => ({ ...page, fileId: id, fileName: result.file?.original_name ?? '' }))
}))

const filedIds = computed(() => new Set(fileIds.value.filter(id => results.value[id]?.file?.status === 'filed')))
const reviewPages = computed(() => pages.value.filter(page => filedIds.value.has(page.fileId)))
const stillProcessing = computed(() => fileIds.value.filter(id => !settled(id)).length)

const multipleFiles = computed(() => fileIds.value.filter(id => results.value[id]?.pages?.length).length > 1)

const expectedPages = computed(() => fileIds.value.reduce((sum, id) => {
  const result = results.value[id]
  const pending = props.pending.find(entry => entry.id === id)
  return sum + (result?.file?.page_count ?? pending?.page_count ?? 0)
}, 0))

const placeholderCount = computed(() => {
  const missing = Math.max(0, expectedPages.value - pages.value.length)
  return Math.min(missing || (pages.value.length ? 0 : 3), 12)
})

const groups = computed(() => {
  const byItem = new Map(targets.value.map(item => [String(item.id), []]))
  const unfiled = []
  reviewPages.value.forEach((page) => {
    const target = assigned.value[page.id]
    if (target && byItem.has(target)) byItem.get(target).push(page)
    else unfiled.push(page)
  })
  return {
    filed: targets.value.filter(item => byItem.get(String(item.id)).length)
      .map(item => ({ item, pages: byItem.get(String(item.id)) })),
    unfiled,
  }
})

const missingNames = computed(() => targets.value
  .filter(item => item.state === 'missing' && !groups.value.filed.some(group => group.item.id === item.id))
  .map(item => item.station?.name)
  .filter(Boolean))

const confirmable = computed(() => fileIds.value.filter(id => results.value[id]?.file?.status === 'filed'))

const uploadPercent = computed(() => {
  const { index, total, stage, done, pages: count, fraction } = upload.value
  if (!total) return 0
  const within = stage === 'prep' ? (count ? (done / count) * 0.3 : 0.05) : 0.3 + fraction * 0.7
  return ((index + within) / total) * 100
})

const uploadText = computed(() => {
  const { index, total, stage, name, fraction } = upload.value
  if (stage === 'prep') return t('employees.portal.bundle.preparing', { name })
  return t('employees.portal.bundle.uploading', { current: index + 1, total, percent: Math.round(fraction * 100) })
})

function say(message) {
  announcement.value = ''
  requestAnimationFrame(() => {
    announcement.value = message
  })
}

function focusHeading() {
  nextTick(() => {
    heading.value?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'auto' })
  })
}

function setPhase(next) {
  if (phase.value === next) return
  phase.value = next
  focusHeading()
}

function pageLabel(page) {
  const base = t('employees.portal.bundle.page', { number: page.page_number })
  return multipleFiles.value && page.fileName ? `${base} · ${page.fileName}` : base
}

function selectId(page) {
  return `${uid}-p-${page.id}`
}

// 1. Pick

function pick(kind) {
  const input = kind === 'camera' ? cameraInput.value : fileInput.value
  if (!input) return
  input.value = ''
  input.click()
}

function onPicked(event) {
  const files = Array.from(event.target.files ?? [])
  event.target.value = ''
  if (!files.length) return
  uploadError.value = null
  picked.value = [
    ...picked.value,
    ...files.map(file => ({ id: ++sequence, file, name: file.name || t('employees.portal.upload.photo_name') })),
  ]
  say(t('employees.portal.bundle.picked', { count: picked.value.length }, picked.value.length))
}

function unpick(entry) {
  picked.value = picked.value.filter(other => other.id !== entry.id)
}

// 2. Prepare and upload, one file at a time.

function prepError(error, name) {
  if (['unsupported', 'too_large', 'encrypted', 'unreadable'].includes(error?.code)) {
    return `${name}: ${t(`employees.portal.upload.errors.${error.code}`)}`
  }
  return null
}

function uploadNext(total, index) {
  const entry = picked.value[0]
  if (!entry || stopped) return Promise.resolve()
  controller = new AbortController()
  upload.value = { index, total, name: entry.name, stage: 'prep', done: 0, pages: 0, fraction: 0 }
  return prepareFile(entry.file, {
    signal: controller.signal,
    onProgress: ({ done, total: count }) => {
      upload.value = { ...upload.value, done, pages: count }
    },
  })
    .then((prep) => {
      if (prep.tooManyPages) {
        const error = new Error('too_many_pages')
        error.code = 'too_many_pages'
        error.pageCount = prep.pageCount
        throw error
      }
      upload.value = { ...upload.value, stage: 'upload', fraction: 0 }
      return portal.uploadBundle(
        toFormData(prep, { intent: 'bundle' }),
        ({ fraction }) => {
          upload.value = { ...upload.value, fraction }
        },
        controller.signal,
      )
    })
    .then((result) => {
      const file = result?.file
      if (!file?.id) throw new Error('upload')
      fileIds.value = [...fileIds.value, file.id]
      // Filing can finish within the upload request; then its pages come back with it.
      const found = Array.isArray(result?.pages) ? result.pages : []
      const settledEarly = ['filed', 'failed'].includes(file.status) && (found.length || file.status === 'failed')
      results.value = { ...results.value, [file.id]: { file: settledEarly ? file : { ...file, status: 'processing' }, pages: settledEarly ? found : [] } }
      picked.value = picked.value.filter(other => other.id !== entry.id)
      return uploadNext(total, index + 1)
    })
}

function start() {
  if (!picked.value.length) {
    if (fileIds.value.length) beginFiling()
    return
  }
  uploadError.value = null
  stopped = false
  setPhase('upload')
  say(t('employees.portal.upload.uploading_short'))
  uploadNext(picked.value.length, 0)
    .then(() => {
      if (stopped) return
      beginFiling()
    })
    .catch((error) => {
      if (error?.code === 'aborted' || error?.name === 'AbortError') return
      if (portal.fatal(error)) return
      const name = upload.value.name
      if (error?.code === 'too_many_pages') {
        uploadError.value = `${name}: ${t('employees.portal.upload.errors.too_many_pages', { count: error.pageCount })}`
      } else {
        uploadError.value = prepError(error, name) ?? portal.errorText(error, 'employees.portal.upload.errors.failed')
      }
      setPhase('pick')
    })
}

function cancelUpload() {
  stopped = true
  controller?.abort()
  setPhase('pick')
}

// 3. Poll until Formy has split and filed every file.

function settled(id) {
  const status = results.value[id]?.file?.status
  return status === 'filed' || status === 'failed'
}

function fetchOne(id) {
  return portal.bundleFile(id)
    .then((result) => {
      const found = result?.pages ?? []
      // Every page already confirmed: this file was filed before (here, or by
      // HR) and has nothing left to review.
      if (result?.file?.status === 'filed' && found.length && found.every(page => page.confirmed)) {
        fileIds.value = fileIds.value.filter(other => other !== id)
        const rest = { ...results.value }
        delete rest[id]
        results.value = rest
        emit('settled', id)
        return 0
      }
      const before = results.value[id]?.pages?.length ?? 0
      results.value = { ...results.value, [id]: { file: result?.file ?? { id, status: 'processing' }, pages: found } }
      return found.length - before
    })
    .catch((error) => {
      // A bundle that is gone (removed, or a stale id) is not a broken link.
      if (portal.status(error) === 404) {
        results.value = { ...results.value, [id]: { file: { id, status: 'failed' }, pages: [] } }
        return 0
      }
      throw error
    })
}

function poll() {
  pollTimer = null
  if (stopped) return
  const open = fileIds.value.filter(id => !settled(id))
  if (!open.length) {
    finishFiling()
    return
  }
  Promise.all(open.map(fetchOne))
    .then((added) => {
      if (stopped) return
      if (added.some(count => count > 0)) {
        say(t('employees.portal.bundle.found', { count: pages.value.length }, pages.value.length))
      }
      if (fileIds.value.every(settled)) {
        finishFiling()
      } else if (Date.now() - pollStarted > POLL_FOR) {
        slow.value = true
        if (filedIds.value.size) finishFiling()
      } else {
        pollTimer = setTimeout(poll, POLL_EVERY)
      }
    })
    .catch(() => {
      if (stopped) return
      // A dropped connection while waiting: keep trying until the time is up.
      if (Date.now() - pollStarted > POLL_FOR) slow.value = true
      else pollTimer = setTimeout(poll, POLL_EVERY * 2)
    })
}

function beginFiling() {
  slow.value = false
  stopped = false
  pollStarted = Date.now()
  setPhase('filing')
  clearTimeout(pollTimer)
  poll()
}

function resumePolling() {
  if (phase.value === 'review') setPhase('filing')
  beginFiling()
}

function proposalFor(page) {
  const id = page.item_id === null || page.item_id === undefined ? '' : String(page.item_id)
  return targetIds.value.has(id) ? id : ''
}

function finishFiling() {
  clearTimeout(pollTimer)
  pollTimer = null
  if (!fileIds.value.length) {
    setPhase('pick')
    return
  }
  if (!filedIds.value.size) {
    setPhase(fileIds.value.every(id => results.value[id]?.file?.status === 'failed') ? 'failed' : 'filing')
    return
  }
  const next = { ...assigned.value }
  reviewPages.value.forEach((page) => {
    if (!(page.id in next)) next[page.id] = proposalFor(page)
  })
  const rects = flipRects()
  assigned.value = next
  setPhase('review')
  say(t('employees.portal.bundle.review_ready', { count: groups.value.filed.length }, groups.value.filed.length))
  nextTick(() => animateFrom(rects, true))
}

// The reveal: each page's thumbnail travels from where it was to its group.

function flipRects() {
  const rects = new Map()
  root.value?.querySelectorAll('[data-flip][data-page-id]').forEach((el) => {
    rects.set(el.dataset.pageId, el.getBoundingClientRect())
  })
  return rects
}

function cancelFlips() {
  flips.forEach(cancel => cancel())
  flips = []
}

function animateFrom(rects, stagger) {
  cancelFlips()
  if (!rects.size || prefersReducedMotion() || !root.value) return
  const elements = Array.from(root.value.querySelectorAll('[data-flip][data-page-id]'))
  elements.forEach((el, index) => {
    const from = rects.get(el.dataset.pageId)
    if (!from) return
    const delay = stagger ? Math.min(index * STAGGER, STAGGER_CAP) : 0
    if (!delay) {
      flips.push(flipFrom(el, from))
      return
    }
    // Hold the tile where it was until its turn, so nothing jumps.
    const to = el.getBoundingClientRect()
    el.style.transformOrigin = '0 0'
    el.style.transform = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / (to.width || 1)}, ${from.height / (to.height || 1)})`
    let stop = null
    const timer = setTimeout(() => {
      el.style.transform = ''
      stop = flipFrom(el, from)
    }, delay)
    flips.push(() => {
      clearTimeout(timer)
      stop?.()
      el.style.transform = ''
      el.style.transformOrigin = ''
    })
  })
}

function move(page, value) {
  const target = value ? String(value) : ''
  if ((assigned.value[page.id] ?? '') === target) return
  const rects = flipRects()
  cancelFlips()
  assigned.value = { ...assigned.value, [page.id]: target }
  const item = targets.value.find(entry => String(entry.id) === target)
  nextTick(() => {
    animateFrom(rects, false)
    const select = document.getElementById(selectId(page))
    select?.focus({ preventScroll: true })
    select?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    say(item
      ? t('employees.portal.bundle.moved', { number: page.page_number, name: item.station?.name ?? '' })
      : t('employees.portal.bundle.moved_out', { number: page.page_number }))
  })
}

// 4. Confirm, one file at a time; the last answer is the fresh portal payload.

function movesFor(id) {
  return reviewPages.value
    .filter(page => page.fileId === id)
    .filter(page => (assigned.value[page.id] ?? '') !== (page.item_id === null || page.item_id === undefined ? '' : String(page.item_id)))
    .map(page => ({ page_id: page.id, item_id: assigned.value[page.id] ? Number(assigned.value[page.id]) || assigned.value[page.id] : null }))
}

function confirm() {
  if (busy.value || !confirmable.value.length) return
  busy.value = true
  failure.value = null
  let latest = null
  const done = []
  confirmable.value
    .reduce((chain, id) => chain.then(() => {
      const moves = movesFor(id)
      return portal.confirmBundle(id, moves.length ? { moves } : {})
        .then((payload) => {
          latest = payload
          done.push(id)
          emit('settled', id)
        })
    }), Promise.resolve())
    .then(() => emit('confirmed', latest))
    .catch((error) => {
      if (portal.fatal(error)) return
      // What was confirmed stays confirmed; only the rest is offered again.
      fileIds.value = fileIds.value.filter(id => !done.includes(id))
      failure.value = portal.errorText(error)
      if (latest) emit('refreshed', latest)
    })
    .finally(() => {
      busy.value = false
    })
}

function restart() {
  stopped = true
  clearTimeout(pollTimer)
  fileIds.value = []
  results.value = {}
  assigned.value = {}
  picked.value = []
  setPhase('pick')
}

function leave() {
  stopped = true
  controller?.abort()
  clearTimeout(pollTimer)
  emit('back')
}

onMounted(() => {
  const open = props.pending.filter(entry => entry?.id && entry.status !== 'failed')
  if (open.length) {
    fileIds.value = open.map(entry => entry.id)
    // Fetched again before deciding, even when already filed: the proposal
    // (the pages and where they go) only comes with the file.
    results.value = Object.fromEntries(open.map(entry => [entry.id, { file: { ...entry, status: 'processing' }, pages: [] }]))
    phase.value = 'filing'
    pollStarted = Date.now()
    poll()
  }
})

onBeforeUnmount(() => {
  stopped = true
  controller?.abort()
  clearTimeout(pollTimer)
  cancelFlips()
})
</script>

<style scoped>
.bundle__head {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding-block-start: 8px;
}

.bundle__back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 48px;
  margin-inline-start: -12px;
  padding-inline: 8px 14px;
  border-radius: var(--radius-lg);
  color: var(--color-brand-700);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  -webkit-tap-highlight-color: transparent;
}

.bundle__back:hover {
  background: var(--color-brand-50);
}

.bundle__back:active {
  background: var(--color-brand-100);
  transform: scale(0.97);
}

.bundle__title {
  margin: 8px 0 0;
  color: var(--color-ink-900);
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  line-height: var(--leading-tight);
  text-wrap: balance;
}

.bundle__title:focus {
  outline: none;
}

.bundle__lead {
  margin: 0;
  color: var(--color-ink-700);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
}

.bundle {
  display: flex;
  flex-direction: column;
}

.bundle__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 16px;
  margin-block-start: 22px;
}

.bundle__failure {
  display: flex;
  gap: 8px;
  margin: 0;
  padding: 12px 14px;
  border-radius: var(--radius-lg);
  background: var(--color-state-danger-surface);
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

.bundle__note {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}

.bundle__pickers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
  gap: 10px;
}

.bundle__pick {
  justify-content: center;
  min-block-size: 56px;
  border-radius: var(--radius-lg);
  font-weight: var(--weight-semibold);
}

.picked {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  list-style: none;
}

.picked__row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-block: 6px;
  padding-inline: 14px 6px;
}

.picked__row + .picked__row {
  border-block-start: 1px solid var(--color-edge);
}

.picked__meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-inline-size: 0;
}

.picked__name {
  overflow: hidden;
  color: var(--color-ink-900);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picked__size {
  color: var(--color-ink-600);
  font-size: var(--text-sm);
}

.progress-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px 16px;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-xl);
  background: var(--color-surface);
}

.progress-card__text {
  margin: 0;
  color: var(--color-ink-800);
  font-size: var(--text-base);
  font-variant-numeric: tabular-nums;
}

.progress-card__bar {
  position: relative;
  block-size: 8px;
  overflow: hidden;
  border-radius: var(--radius-full);
  background: var(--color-ink-100);
}

.progress-card__fill {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--color-brand-500);
  transform-origin: right;
  transition: transform 220ms linear;
}

.bundle__slow {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 14px 16px;
  border-radius: var(--radius-lg);
  background: var(--color-state-review-surface);
  color: var(--color-state-review-ink);
  font-size: var(--text-base);
}

.bundle__slow p {
  margin: 0;
}

.pile {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.pile__tile {
  animation: tile-in 320ms var(--ease-out) both;
}

.pile__tile--placeholder .thumb {
  background: var(--color-ink-100);
  animation: breathe 1.6s ease-in-out infinite;
}

.thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  inline-size: 100%;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: var(--shadow-xs);
}

.thumb img {
  inline-size: 100%;
  block-size: 100%;
  object-fit: contain;
}

.thumb__number {
  color: var(--color-ink-500);
  font-size: var(--text-lg);
  font-weight: var(--weight-semibold);
  font-variant-numeric: tabular-nums;
}

.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-xl);
  background: var(--color-surface);
}

.group--unfiled {
  border-style: dashed;
  border-color: var(--color-state-review-edge);
  background: var(--color-state-review-surface);
}

.group__title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.group__name {
  flex: 1;
  min-inline-size: 0;
}

.group__count {
  flex: none;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  font-weight: var(--weight-regular);
}

.group__hint {
  margin: 0;
  color: var(--color-state-review-ink);
  font-size: var(--text-sm);
}

.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
  gap: 14px 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* A lone page: its thumbnail keeps a tile's size, its "move" control gets the card's width. */
.tiles:has(> .tile:only-child) {
  grid-template-columns: minmax(0, 1fr);
}

.tiles:has(> .tile:only-child) .thumb--large {
  inline-size: min(100%, 11rem);
}

.tile {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-inline-size: 0;
}

.thumb--large {
  border-radius: var(--radius-md);
}

.tile__caption {
  color: var(--color-ink-700);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.tile__label {
  color: var(--color-ink-600);
  font-size: var(--text-xs);
  animation: fade-in 240ms var(--ease-out) both;
  animation-delay: calc(240ms + var(--i, 0) * 30ms);
}

.tile__select {
  inline-size: 100%;
  min-block-size: 48px;
  padding-block: 8px;
  padding-inline: 10px 36px;
  border: 1px solid var(--color-ink-300);
  border-radius: var(--radius-md);
  background-color: var(--color-surface);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%2352526a'%3E%3Cpath fill-rule='evenodd' d='M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z' clip-rule='evenodd'/%3E%3C/svg%3E");
  background-position: left 10px center;
  background-repeat: no-repeat;
  background-size: 18px;
  color: var(--color-ink-900);
  font-size: var(--text-base);
  appearance: none;
}

.tile__select:focus-visible {
  border-color: var(--color-brand-500);
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

.bar-note {
  margin: 0 0 8px;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  text-align: center;
}

@keyframes tile-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.96);
  }
}

@keyframes fade-in {
  from {
    opacity: 0;
  }
}

@keyframes breathe {
  50% {
    opacity: 0.55;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pile__tile,
  .tile__label,
  .pile__tile--placeholder .thumb {
    animation: none;
  }
}

@media (forced-colors: active) {
  .progress-card__fill {
    background: Highlight;
  }

  .tile__select {
    appearance: auto;
    background-image: none;
  }
}
</style>
