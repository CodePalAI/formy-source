<template>
  <div class="workspace" :class="{ 'workspace--mobile': mobile }" data-testid="review-workspace">
    <div v-if="notFound" class="mx-auto max-w-lg px-6 py-16 text-center">
      <h1 class="text-lg font-semibold text-ink-900">{{ t('review.workspace.not_found_title') }}</h1>
      <p class="mt-1.5 text-sm leading-6 text-ink-600">{{ t('review.workspace.not_found_body') }}</p>
      <UButton class="mt-5" :to="{ name: 'review' }" color="neutral" variant="outline" :label="t('review.workspace.back')" />
    </div>

    <div v-else-if="!document" class="flex flex-1 flex-col" aria-busy="true">
      <div class="flex items-center gap-4 border-b border-ink-100 px-5 py-4">
        <USkeleton class="h-10 w-72 rounded-lg" />
        <USkeleton class="ms-auto h-10 w-80 rounded-lg" />
      </div>
      <div class="flex flex-1">
        <USkeleton class="m-4 hidden h-96 w-[340px] rounded-xl md:block" />
        <div class="flex flex-1 justify-center gap-8 bg-surface-sunken p-10">
          <USkeleton class="aspect-[595/842] w-72 rounded" />
          <USkeleton class="hidden aspect-[595/842] w-72 rounded lg:block" />
        </div>
      </div>
    </div>

    <template v-else>
      <ReviewVerdictStrip
        :document="document"
        :can-write="canWrite"
        :can-check="canCheck"
        :rechecking="rechecking"
        :mobile="mobile"
        @message="revealMessage"
        @recheck="chooseRecheck"
        @retry="retry"
        @delete="erase"
        @original="openOriginal"
      />

      <div ref="body" class="body">
        <aside class="course-pane" :aria-label="t('review.course.aria')" :inert="lift.open">
          <ReviewCourse
            ref="course"
            :document="document"
            :active-id="hoverId"
            :can-write="canWrite"
            :can-check="canCheck"
            :retrying="retrying"
            :mobile="mobile"
            :pdf-ready="pdfReady"
            :render="render"
            :save-message="saveMessage"
            :show-notes="showNotes"
            @notes="showNotes = $event"
            @open="openFinding"
            @hover="hoverId = $event"
            @page="openPage"
            @retry="retry"
          />
        </aside>

        <section ref="tablePane" class="table-pane" :aria-label="t('review.table.aria')" :inert="lift.open">
          <h2 v-if="mobile" class="px-4 pt-4 text-sm font-semibold text-ink-900">{{ t('review.table.all_pages') }}</h2>
          <div class="flex min-h-full">
            <ReviewTable
              ref="table"
              class="flex-1"
              :document="document"
              :active-id="hoverId"
              :lifted-page="lift.open ? lift.page : null"
              :enter-marks="enterMarks"
              :pdf-ready="pdfReady"
              :render="render"
              :thumb-for="thumbFor"
              :strip="mobile"
              :show-notes="showNotes"
              @open="onSheetOpen"
              @hover="hoverId = $event"
            />
            <div v-if="!mobile && pageCount >= 12" class="py-4 pe-3">
              <ReviewPageRail :page-count="pageCount" :marks="marks" :current="lift.open ? lift.page : null" @go="goToPage" />
            </div>
          </div>
        </section>

        <ReviewLift
          v-if="lift.open && liftPageMeta"
          ref="liftView"
          :page="lift.page"
          :page-meta="liftPageMeta"
          :page-count="pageCount"
          :findings="liftFindings"
          :selected-id="lift.findingId"
          :focus="lift.focus"
          :thumb="thumbFor(lift.page)"
          :source="lift.source"
          :source-for="(index) => table?.sheetEl(index)"
          :pdf-ready="pdfReady"
          :render="render"
          :mobile="mobile"
          @close="lift.closing = true"
          @closed="onLiftClosed"
          @step="step"
          @select="selectFinding"
          @page="liftToPage"
          @seen="toggleSeen"
        >
          <ReviewFindingDetail
            v-if="liftFinding"
            :finding="liftFinding"
            :position="liftPosition"
            :total="ordered.length"
            :page-meta="pageMeta(liftFinding.page)"
            :pdf-ready="pdfReady"
            :render="render"
            :can-write="canWrite"
            :busy="busyFinding === liftFinding.id"
            :mobile="mobile"
            @close="liftView?.close()"
            @step="step"
            @seen="toggleSeen"
            @dismiss="dismiss"
            @restore="restore"
            @goto="lookAt"
          />
          <div v-else class="flex min-h-full flex-col">
            <div class="flex items-center border-b border-ink-100 px-3 py-2">
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-heroicons-arrow-right"
                class="min-h-11 ltr:[&_svg]:rotate-180"
                :label="t('review.lift.back')"
                @click="liftView?.close()"
              />
            </div>
            <div class="px-5 py-5">
              <p class="text-sm font-semibold text-ink-900">{{ t('review.table.page', { page: lift.page }) }}</p>
              <p class="mt-1 text-sm leading-6 text-ink-600">{{ processing ? t('review.lift.page_reading') : t('review.lift.page_clean') }}</p>
            </div>
          </div>
        </ReviewLift>
      </div>

      <input ref="recheckInput" type="file" accept="application/pdf,.pdf" class="sr-only" tabindex="-1" aria-hidden="true" @change="onRecheckFile">
    </template>
  </div>
</template>

<script setup>
/**
 * "עין שנייה" — one review: the light table.
 *
 * The verdict strip on top; the course card (findings by page, summary,
 * agent message, what passed) docked at the start edge; the proposal's pages
 * on the light table with every finding a reticle on its spot. A page or a
 * finding lifts into a reading view framed on the finding, with its card.
 * While the check runs this same screen shows it happening: sheets as pages
 * are drawn, a scan line over the pages being read, leads as they arrive,
 * the real stage in the strip — then the verdict.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import ReviewCourse from '~/components/review/ReviewCourse.vue'
import ReviewFindingDetail from '~/components/review/ReviewFindingDetail.vue'
import ReviewLift from '~/components/review/ReviewLift.vue'
import ReviewPageRail from '~/components/review/ReviewPageRail.vue'
import ReviewTable from '~/components/review/ReviewTable.vue'
import ReviewVerdictStrip from '~/components/review/ReviewVerdictStrip.vue'
import { reviewApi } from '~/api/review'
import { useReviewDocument } from '~/composables/review/useReviewDocument'
import { useReviewGate } from '~/composables/review/useReviewGate'
import { useReviewPdf } from '~/composables/review/useReviewPdf'
import { isNote, isProcessing, marksByPage, openFindings, readingOrder, stepFinding } from '~/lib/review/format'
import { isReviewPaused } from '~/lib/review/paused'
import { readableServerMessage } from '~/lib/server-message'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const alert = useAlert()
const { workspaceId, canWrite, canCheck, retry: refreshAccess } = useReviewGate()
const documentId = computed(() => String(route.params.id || ''))
const { document, notFound, replace } = useReviewDocument(workspaceId, documentId)
const { pdf, render } = useReviewPdf(document)
const mobile = useMediaQuery('(max-width: 767px)')

const table = ref(null)
const course = ref(null)
const liftView = ref(null)
const recheckInput = ref(null)
const hoverId = ref(null)
const enterMarks = ref(false)
// Notes are folded until staff open their list; then they are marked and stepped through too.
const showNotes = ref(false)
const rechecking = ref(false)
const retrying = ref(false)
const busyFinding = ref(null)
const lift = reactive({ open: false, closing: false, page: null, findingId: null, focus: null, source: null })
const thumbs = new Map()

const pdfReady = computed(() => Boolean(pdf.value))
const processing = computed(() => isProcessing(document.value))
const pageCount = computed(() => Number(document.value?.page_count || document.value?.pages?.length || 0))
const allFindings = computed(() => document.value?.findings || [])
const openList = computed(() => openFindings(allFindings.value))
const openWithPlace = computed(() => openList.value.filter((finding) => finding.page != null))
const marks = computed(() => marksByPage(allFindings.value))
const liftFinding = computed(() => allFindings.value.find((finding) => finding.id === lift.findingId) || null)
const ordered = computed(() => readingOrder(allFindings.value, { notes: showNotes.value || isNote(liftFinding.value) }))
const liftFindings = computed(() => openList.value.filter((finding) => showNotes.value || !isNote(finding) || finding.id === lift.findingId))
const liftPosition = computed(() => Math.max(1, ordered.value.findIndex((finding) => finding.id === lift.findingId) + 1))
const liftPageMeta = computed(() => (lift.page ? pageMeta(lift.page) : null))

useChildBreadcrumbs(() => [{ label: document.value?.file?.name || t('review.title') }])
useOpnSeoMeta({ title: () => document.value?.file?.name || t('review.title'), robots: 'noindex, nofollow' })

/** A page's thumbnail link, kept from its first sighting: the signature changes on every poll. */
function thumbFor(index) {
  const key = `${document.value?.id}:${index}`
  const url = (document.value?.pages || []).find((page) => page.index === index)?.thumb_url || null
  if (!thumbs.has(key) && url) thumbs.set(key, url)
  return thumbs.get(key) || url
}

function pageMeta(index) {
  return (document.value?.pages || []).find((page) => page.index === index) || { index, width: 595, height: 842 }
}

// The marks drop onto the table once per open: when the answer is first shown.
watch(() => document.value?.status, (status, before) => {
  if (status === 'done' && before !== 'done') {
    enterMarks.value = true
    setTimeout(() => { enterMarks.value = false }, 1600)
  }
}, { immediate: true })

watch(documentId, () => {
  lift.open = false
  thumbs.clear()
})

function openLift({ page, findingId = null, el = null, focus = null }) {
  if (!page) return
  lift.page = page
  lift.findingId = findingId
  lift.focus = focus
  lift.source = el || table.value?.sheetEl(page) || null
  lift.closing = false
  lift.open = true
}

function onSheetOpen({ page, findingId, el }) {
  openLift({ page, findingId, el })
}

/** The page a finding is shown on: its own, or — for one about the whole proposal — where it points. */
function pageFor(finding) {
  return finding?.page ?? finding?.related?.[0]?.page ?? 1
}

function openFinding(finding) {
  openLift({ page: pageFor(finding), findingId: finding.id, focus: finding.page ? null : (finding.related?.[0] ?? null) })
}

/** The finding a page opens on: a blocking or review one first, a note only when notes are shown. */
function firstOn(page) {
  const here = openWithPlace.value.filter((finding) => finding.page === page)
  return here.find((finding) => !isNote(finding)) || (showNotes.value ? here[0] : null) || null
}

function openPage(page) {
  const first = firstOn(page)
  openLift({ page, findingId: first?.id || null })
}

function selectFinding(id) {
  const finding = allFindings.value.find((item) => item.id === id)
  if (!finding) return
  lift.findingId = id
  lift.page = pageFor(finding)
  lift.focus = finding.page ? null : (finding.related?.[0] ?? null)
}

function step(delta) {
  const next = stepFinding(allFindings.value, lift.findingId, delta, { notes: showNotes.value || isNote(liftFinding.value) })
  if (next) selectFinding(next.id)
}

function liftToPage(page) {
  if (page < 1 || page > pageCount.value) return
  const first = firstOn(page)
  lift.page = page
  lift.findingId = first?.id || null
  lift.focus = null
}

function lookAt(place) {
  lift.page = place.page
  lift.focus = { bbox: place.bbox }
}

function onLiftClosed(returnFocus) {
  lift.open = false
  lift.closing = false
  if (messageAfterLift) {
    messageAfterLift = false
    nextTick(() => course.value?.revealMessage())
    return
  }
  nextTick(() => {
    const row = lift.findingId && window.document.querySelector(`[data-finding-row="${lift.findingId}"]`)
    const target = row || returnFocus
    target?.focus?.({ preventScroll: true })
  })
}

function goToPage(index) {
  table.value?.reveal(index)
}

function applyAnswer(response) {
  if (response?.document) replace(response.document)
}

function updateFinding(finding, body) {
  busyFinding.value = finding.id
  return reviewApi.findings.update(workspaceId.value, finding.id, body)
    .then(applyAnswer)
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) || t('review.errors.save'))
      throw error
    })
    .finally(() => { busyFinding.value = null })
}

function toggleSeen(finding) {
  if (!canWrite.value || finding.status === 'dismissed') return
  updateFinding(finding, { seen: !finding.seen }).catch(() => {})
}

function dismiss({ finding, reason }) {
  updateFinding(finding, { status: 'dismissed', reason })
    .then(() => {
      alert.success(t('review.detail.dismissed_toast'), 4000)
      const next = stepFinding(allFindings.value, finding.id, 1)
      if (next && next.id !== finding.id) selectFinding(next.id)
    })
    .catch(() => {})
}

function restore(finding) {
  updateFinding(finding, { status: 'open' }).catch(() => {})
}

function saveMessage(text) {
  return reviewApi.documents.saveMessage(workspaceId.value, documentId.value, text)
    .then(applyAnswer)
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) || t('review.errors.save'))
      throw error
    })
}

// "הודעה לסוכן" while a page is lifted: the page goes back first, then the message opens.
let messageAfterLift = false

function revealMessage() {
  if (lift.open) {
    messageAfterLift = true
    liftView.value?.close()
    return
  }
  course.value?.revealMessage()
}

function chooseRecheck() {
  recheckInput.value?.click()
}

function onRecheckFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  rechecking.value = true
  reviewApi.documents.recheck(workspaceId.value, documentId.value, file)
    .then((response) => {
      const next = response?.document?.id
      if (next) router.push({ name: 'review-id', params: { id: next } })
    })
    .catch((error) => checkRefused(error, 'review.errors.upload'))
    .finally(() => { rechecking.value = false })
}

function retry() {
  retrying.value = true
  reviewApi.documents.retry(workspaceId.value, documentId.value)
    .then(applyAnswer)
    .catch((error) => checkRefused(error, 'review.errors.retry'))
    .finally(() => { retrying.value = false })
}

/** A recheck or retry that failed; one refused because the switch went off since access was asked also updates the page. */
function checkRefused(error, fallback) {
  if (isReviewPaused(error)) refreshAccess()
  alert.error(readableServerMessage(error, { locale: locale.value }) || t(fallback))
}

function erase() {
  alert.confirm(t('review.actions.delete_confirm'), () => {
    reviewApi.documents.remove(workspaceId.value, documentId.value)
      .then(() => {
        alert.success(t('review.actions.deleted'), 4000)
        router.push({ name: 'review' })
      })
      .catch((error) => alert.error(readableServerMessage(error, { locale: locale.value }) || t('review.errors.delete')))
  }, null, 10000, { successLabel: t('review.actions.delete'), color: 'error' })
}

function openOriginal() {
  if (document.value?.file_url) window.open(document.value.file_url, '_blank', 'noopener')
}

// On the table: j / k open the reading view on the next / previous finding.
function onTableKey(event) {
  if (lift.open || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
  if (event.key === 'j' || event.key === 'k') {
    const next = stepFinding(allFindings.value, null, event.key === 'j' ? 1 : -1)
    if (next) {
      event.preventDefault()
      openFinding(next)
    }
  }
}

onMounted(() => window.addEventListener('keydown', onTableKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onTableKey))
</script>

<style scoped>
.workspace {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
  border-top: 1px solid var(--color-ink-100);
}

.body {
  position: relative;
  display: flex;
  min-height: 0;
  flex: 1;
}

.course-pane {
  width: 360px;
  flex: none;
  overflow-y: auto;
  border-inline-end: 1px solid var(--color-ink-100);
  background: #fff;
  overscroll-behavior: contain;
}

.table-pane {
  position: relative;
  min-width: 0;
  flex: 1;
  overflow-y: auto;
  background: var(--color-surface-sunken);
  overscroll-behavior: contain;
}

/* Phone: the findings first, then every page in one strip; the page scrolls as one. */
.workspace--mobile {
  height: auto;
  overflow: visible;
}

.workspace--mobile .body {
  flex-direction: column;
}

.workspace--mobile .course-pane,
.workspace--mobile .table-pane {
  width: 100%;
  overflow: visible;
  border-inline-end: 0;
}

.workspace--mobile .table-pane :deep(.light-table) {
  padding: 12px 16px 24px;
}
</style>
