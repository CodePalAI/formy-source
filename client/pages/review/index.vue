<template>
  <div
    class="mx-auto w-full max-w-6xl px-4 pb-8 pt-1 sm:px-6 lg:px-8"
    data-testid="review-queue"
    @dragenter="onPageDragEnter"
    @dragover.prevent
    @dragleave="onPageDragLeave"
    @drop.prevent="onPageDrop"
  >
    <header>
      <h1 class="text-2xl font-semibold text-ink-900">{{ t('review.title') }}</h1>
      <p class="mt-1 max-w-3xl text-pretty text-sm leading-6 text-ink-600">{{ t('review.queue.lede') }}</p>
    </header>

    <ReviewDropZone
      class="mt-5"
      :disabled="!canCheck"
      :paused="paused"
      :uploading="uploading"
      :active="pageDrag"
      :limits="limits"
      @files="upload"
    />

    <section class="mt-8" :aria-labelledby="'review-queue-title'">
      <h2 id="review-queue-title" class="sr-only">{{ t('review.queue.title') }}</h2>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink-100">
        <nav class="-mb-px flex min-w-0 gap-0.5 overflow-x-auto" :aria-label="t('review.queue.filters')">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="tab"
            :class="{ 'is-on': filter === tab.key }"
            :aria-pressed="filter === tab.key"
            :data-testid="`review-filter-${tab.key}`"
            @click="setFilter(tab.key)"
          >
            {{ t(`review.queue.filter.${tab.key}`) }}
            <span v-if="tab.count !== null" class="count tabular-nums">{{ tab.count }}</span>
          </button>
        </nav>
        <UInput
          v-model="search"
          :dir="fieldDir(search)"
          class="ms-auto w-full pb-2 sm:w-72"
          icon="i-heroicons-magnifying-glass"
          size="sm"
          :placeholder="t('review.queue.search')"
          :aria-label="t('review.queue.search')"
          data-testid="review-search"
        />
      </div>

      <ul v-if="uploadingNames.length" class="mt-2" aria-live="polite">
        <li v-for="name in uploadingNames" :key="name" class="flex items-center gap-4 px-4 py-3.5">
          <span class="flex w-[168px] shrink-0 gap-1" aria-hidden="true">
            <span class="h-[34px] w-6 bg-white shadow-[0_0_0_1px_rgb(198_212_229)]" />
          </span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-ink-700">{{ t('review.drop.uploading_one') }}</span>
            <span class="block truncate text-xs text-ink-500" dir="auto">{{ name }}</span>
          </span>
        </li>
      </ul>

      <div v-if="query.isPending.value && !documents.length" class="mt-2 space-y-2" aria-busy="true">
        <USkeleton v-for="n in 3" :key="n" class="h-20 w-full rounded-xl" />
      </div>

      <ul v-else-if="documents.length" class="mt-2 divide-y divide-ink-100">
        <ReviewQueueRow v-for="item in documents" :key="item.id" :item="item" :thumb-for="thumbFor" :now="now" />
      </ul>

      <div v-else-if="!uploadingNames.length" class="py-14 text-center">
        <p class="text-sm font-medium text-ink-800">{{ emptyTitle }}</p>
        <p class="mt-1 text-sm text-ink-500">{{ emptyBody }}</p>
      </div>

      <div v-if="meta.last_page > 1" class="mt-4 flex items-center justify-center gap-2">
        <UButton size="sm" color="neutral" variant="ghost" icon="i-heroicons-chevron-right" :disabled="page <= 1" :label="t('review.queue.prev')" @click="page--" />
        <span class="text-xs tabular-nums text-ink-500">{{ t('review.queue.page', { page, total: meta.last_page }) }}</span>
        <UButton size="sm" color="neutral" variant="ghost" trailing-icon="i-heroicons-chevron-left" :disabled="page >= meta.last_page" :label="t('review.queue.next')" @click="page++" />
      </div>

      <p class="mt-8 text-xs leading-5 text-ink-500">{{ t('review.queue.retention', { days: limits.retentionDays }) }}</p>
    </section>
  </div>
</template>

<script setup>
/**
 * "עין שנייה" — the queue: a calm drop zone above the list of checks.
 *
 * One file dropped opens its review at once, so staff watch it being read;
 * several stay here, each row showing its real stage until it answers. Rows
 * poll while any check runs. Filters by verdict or state; search by name,
 * ID or agent.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { refDebounced } from '@vueuse/core'
import ReviewDropZone from '~/components/review/ReviewDropZone.vue'
import ReviewQueueRow from '~/components/review/ReviewQueueRow.vue'
import { reviewApi } from '~/api/review'
import { useReviewGate } from '~/composables/review/useReviewGate'
import { useReviewQueue } from '~/composables/review/useReviewQueue'
import { QUEUE_FILTERS, screenFiles } from '~/lib/review/format'
import { isReviewPaused } from '~/lib/review/paused'
import { fieldDir } from '~/lib/bidi.js'
import { readableServerMessage } from '~/lib/server-message'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const router = useRouter()
const alert = useAlert()
const { workspaceId, canCheck, paused, limits, retry: refreshAccess } = useReviewGate()

const filter = ref('all')
const search = ref('')
const searchQuery = refDebounced(search, 300)
const page = ref(1)
const uploading = ref(false)
const uploadingNames = ref([])
const pageDrag = ref(false)
const now = ref(Date.now())
const thumbs = new Map()
let dragDepth = 0
let clock = null

const filters = computed(() => ({
  ...(QUEUE_FILTERS.find((item) => item.key === filter.value)?.query || {}),
  q: searchQuery.value.trim() || undefined,
  page: page.value > 1 ? page.value : undefined,
}))

const { query, documents, counts, meta, invalidate } = useReviewQueue(workspaceId, filters)

const tabs = computed(() => QUEUE_FILTERS
  .filter((item) => item.key !== 'failed' || (counts.value.failed || 0) > 0)
  .map((item) => ({ key: item.key, count: counts.value[item.key] ?? null })))

const emptyTitle = computed(() => (filter.value === 'all' && !searchQuery.value ? t('review.queue.empty_title') : t('review.queue.no_match_title')))
const emptyBody = computed(() => (filter.value === 'all' && !searchQuery.value ? t('review.queue.empty_body') : t('review.queue.no_match_body')))

watch([filter, searchQuery], () => { page.value = 1 })

function setFilter(key) {
  filter.value = key
}

/** A page's thumbnail link, kept from its first sighting: the signature changes on every poll. */
function thumbFor(item, index) {
  const key = `${item.id}:${index}`
  const url = (item.pages || []).find((p) => p.index === index)?.thumb_url || null
  if (!thumbs.has(key) && url) thumbs.set(key, url)
  return thumbs.get(key) || url
}

function upload(files) {
  if (!canCheck.value || uploading.value) return
  const { accepted, rejected } = screenFiles(files, limits.value)
  if (rejected.length) {
    alert.error(rejected.map((item) => `${item.name}: ${t(`review.drop.rejected.${item.reason}`, { mb: limits.value.maxFileMb, files: limits.value.maxFiles })}`).join('\n'))
  }
  if (!accepted.length) return
  uploading.value = true
  uploadingNames.value = accepted.map((file) => file.name)
  reviewApi.documents.upload(workspaceId.value, accepted)
    .then((response) => {
      const taken = response?.accepted || []
      const refused = response?.rejected || []
      if (refused.length) alert.error(refused.map((item) => `${item.filename}: ${item.message}`).join('\n'))
      if (taken.length === 1 && accepted.length === 1) {
        if (taken[0].duplicate) alert.success(t('review.drop.duplicate'), 5000)
        return router.push({ name: 'review-id', params: { id: taken[0].document.id } })
      }
      if (taken.length) {
        alert.success(t('review.drop.accepted', { count: taken.length }, taken.length), 5000)
        filter.value = 'all'
      }
      return invalidate()
    })
    .catch((error) => {
      // The switch went off since access was asked: the server says so, and the page catches up.
      if (isReviewPaused(error)) refreshAccess()
      alert.error(readableServerMessage(error, { locale: locale.value }) || t('review.errors.upload'))
    })
    .finally(() => {
      uploading.value = false
      uploadingNames.value = []
    })
}

function hasFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes('Files')
}

function onPageDragEnter(event) {
  if (!hasFiles(event) || !canCheck.value) return
  dragDepth++
  pageDrag.value = true
}

function onPageDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) pageDrag.value = false
}

function onPageDrop(event) {
  dragDepth = 0
  pageDrag.value = false
  const files = Array.from(event.dataTransfer?.files || [])
  if (files.length) upload(files)
}

onMounted(() => { clock = setInterval(() => { now.value = Date.now() }, 30000) })
onBeforeUnmount(() => clearInterval(clock))
</script>

<style scoped>
.tab {
  display: inline-flex;
  min-height: 44px;
  flex: none;
  align-items: center;
  gap: 6px;
  border-bottom: 2px solid transparent;
  padding: 0 10px;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink-500);
  transition: color 120ms ease-out, border-color 120ms ease-out;
}

@media (hover: hover) and (pointer: fine) {
  .tab:hover {
    color: var(--color-ink-800);
  }
}

.tab.is-on {
  border-bottom-color: var(--color-brand-500);
  color: var(--color-brand-700);
}

.tab:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: -2px;
}

.count {
  border-radius: var(--radius-full);
  background: var(--color-ink-50);
  padding: 0 7px;
  font-size: 0.75rem;
  line-height: 18px;
  color: var(--color-ink-600);
}

.tab.is-on .count {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
}
</style>
