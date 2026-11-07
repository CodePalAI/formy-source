<template>
  <!-- Beside the map the block keeps the column's width (16rem at 1280), also where the dock spans the page -->
  <div class="flex flex-col" :class="docked ? 'gap-3 max-xl:max-w-[16rem]' : 'gap-5'" data-testid="studio-results">
    <section :class="docked ? '' : 'rounded-2xl border border-ink-200/80 bg-white p-5 sm:p-6'" aria-labelledby="studio-results-title">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0">
          <h2 id="studio-results-title" class="flex items-center gap-2 font-semibold text-ink-900" :class="docked ? 'text-base' : 'text-lg'">
            <UIcon :name="outcome.icon" class="h-6 w-6 shrink-0" :class="outcome.tone" aria-hidden="true" />
            {{ resultTitle }}
          </h2>
          <p v-if="outcomeKey === 'rolled_back'" class="mt-1 max-w-2xl text-pretty text-sm leading-6 text-ink-600">{{ t('studio.results.rolled_back_body') }}</p>
          <p v-if="outcomeKey === 'rolled_back' && undoConflicts" class="mt-1 max-w-2xl text-sm leading-6 text-amber-900" data-testid="studio-results-undo-conflicts">{{ t('studio.results.rolled_back_conflicts', { count: formatCount(undoConflicts) }, undoConflicts) }}</p>
          <p v-else-if="outcomeKey === 'cancelled'" class="mt-1 max-w-2xl text-sm leading-6 text-ink-600">{{ t('studio.results.cancelled_body') }}</p>
          <p v-else-if="outcomeKey === 'failed'" class="mt-1 max-w-2xl text-sm leading-6 text-ink-600" data-testid="studio-results-failed-body">{{ t('studio.results.failed_body') }}</p>
          <!-- Whether the library changed yet, said once: nothing reaches it until it is approved -->
          <p v-if="libraryLine" class="mt-1 max-w-2xl text-pretty text-sm leading-6 text-ink-800" role="status" data-testid="studio-results-library-line">{{ libraryLine }}</p>

          <!-- Beside the map the counts are the one list that running showed too; once undone, the body says what happened -->
          <GradeCountList v-if="docked && !rolledBack" class="mt-2" :counts="counts" @focus-grade="grade => emit('focus-grade', grade)" />
        </div>

        <div v-if="!rolledBack && !readOnly" class="flex gap-2" :class="docked ? 'w-full flex-col items-stretch' : 'flex-wrap items-center'">
          <!-- Beside the map: the documents to check, all of them, one at a time -->
          <UButton
            v-if="docked && canReviewRun && counts.yellow"
            color="neutral"
            variant="outline"
            class="justify-center max-sm:min-h-11"
            icon="i-heroicons-play"
            :loading="courseLoading"
            :label="t('studio.results.course', { count: formatCount(counts.yellow) }, counts.yellow)"
            data-testid="studio-results-course"
            @click="startYellowCourse"
          />
          <UButton
            v-if="counts.red"
            class="max-sm:min-h-11"
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-path"
            :loading="busy === 'retry_failed'"
            :disabled="Boolean(busy)"
            :label="docked ? undefined : t('studio.results.retry_failed', { count: formatCount(counts.red) }, counts.red)"
            data-testid="studio-results-retry"
            @click="retryFailed"
          >
            <!-- Beside the map, a narrow column: the label wraps rather than being cut -->
            <span v-if="docked" class="whitespace-normal text-center">{{ t('studio.results.retry_failed', { count: formatCount(counts.red) }, counts.red) }}</span>
          </UButton>
          <UButton
            v-if="canReviewRun && greenToApprove > 0"
            class="max-sm:min-h-11"
            color="primary"
            icon="i-heroicons-check-badge"
            :loading="busy === 'approve_green'"
            :disabled="approvedGreen || Boolean(busy)"
            :label="t('studio.results.approve_green', { count: formatCount(greenToApprove) })"
            data-testid="studio-results-approve-green"
            @click="approveGreen"
          />
          <p
            v-else-if="canReviewRun && approvedCount > 0"
            class="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700"
            data-testid="studio-results-approved-green-done"
          >
            <UIcon name="i-heroicons-check" class="h-4 w-4" aria-hidden="true" />
            {{ t('studio.results.approved_count', { count: formatCount(approvedCount) }, approvedCount) }}
          </p>
          <!--
            The way back is always in sight, as the done state's last word, here
            and on the change's page: a quiet link, set apart from the approve button.
          -->
          <UButton
            v-if="canRollback && undoReach"
            color="neutral"
            variant="link"
            class="justify-start px-0 text-red-700 max-sm:min-h-11"
            :class="{ 'ms-3': !docked }"
            icon="i-heroicons-arrow-uturn-left"
            :disabled="Boolean(busy)"
            :label="t('studio.results.undo')"
            data-testid="studio-results-undo"
            @click="undoOpen = true"
          />
        </div>
      </div>

      <!-- What this approval or undo did to the person's saved questions: quiet, at most two -->
      <div v-if="questionShifts.length" role="status" class="mt-3" data-testid="studio-results-question-shifts">
        <p v-for="shift in questionShifts" :key="shift.id" class="flex min-w-0 items-start gap-1.5 text-sm leading-6 text-ink-700">
          <UIcon name="i-heroicons-bookmark" class="mt-1 h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
          <span class="min-w-0 text-pretty">
            <span class="font-medium text-ink-900" dir="auto">{{ shift.name }}:</span>
            <span class="tabular-nums">{{ t('studio.results.question_shift_counts', { count: formatCount(shift.after), before: formatCount(shift.before) }) }}</span>
          </span>
        </p>
      </div>
    </section>

    <!-- Beside the map: the change's page keeps the full list -->
    <UButton
      v-if="docked"
      color="neutral"
      variant="link"
      class="self-start px-0 text-brand-700 max-sm:min-h-11"
      trailing-icon="i-heroicons-arrow-left"
      :ui="{ trailingIcon: 'ltr:-scale-x-100' }"
      :to="{ name: 'studio-runs-id', params: { id: run.id } }"
      :label="t('studio.results.full_list')"
      data-testid="studio-results-full-list"
    />

    <template v-if="!docked">
    <div class="flex flex-col gap-2.5">
      <div class="inline-flex w-fit flex-wrap rounded-xl bg-ink-100 p-1" role="group" :aria-label="t('studio.results.filter_aria')">
        <button
          v-for="option in filterOptions"
          :key="option.value"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium t-fast max-sm:min-h-11"
          :class="filter === option.value ? 'bg-white text-ink-900 shadow-xs' : 'text-ink-600 hover:text-ink-900'"
          :aria-pressed="filter === option.value"
          :data-testid="`studio-results-filter-${option.value}`"
          @click="setFilter(option.value)"
        >
          <UIcon v-if="option.icon" :name="option.icon" class="h-4 w-4" :class="option.iconClass" aria-hidden="true" />
          {{ option.label }}
          <span class="tabular-nums text-ink-500">{{ formatCount(option.count) }}</span>
        </button>
      </div>

      <!-- Why the documents to check need a person, one family each: together
           they add up to the 🟡 count, so none is out of reach. -->
      <div v-if="reasonSupported && (filter === 'all' || filter === 'yellow')" class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('studio.results.reason_filter_aria')">
        <UTooltip v-for="option in shownReasons" :key="option.value" :text="option.hint" :content="{ side: 'top' }">
          <button
            type="button"
            class="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium t-fast max-sm:min-h-11"
            :class="reason === option.value ? option.active : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300'"
            :aria-pressed="reason === option.value"
            :data-testid="`studio-results-reason-${option.value}`"
            @click="setReason(option.value)"
          >
            <UIcon :name="option.icon" class="h-4 w-4" :class="reason === option.value ? '' : option.iconClass" aria-hidden="true" />
            {{ option.label }}
            <span v-if="option.count !== null" class="tabular-nums opacity-80">{{ formatCount(option.count) }}</span>
          </button>
        </UTooltip>
      </div>
      <!-- The documents to check, as a course: all of them in this filter, one
           at a time, ← → between them. Counted once the 🟡 list itself is here. -->
      <div v-if="filter === 'yellow' && !listQuery.isPlaceholderData.value && total > 0" class="flex">
        <UButton
          color="primary"
          variant="soft"
          class="text-brand-700"
          icon="i-heroicons-play"
          :loading="courseLoading"
          :label="t('studio.results.course', { count: formatCount(total) }, total)"
          data-testid="studio-results-course"
          @click="startCourse"
        />
      </div>
      <p v-if="!serverBuckets && scan.truncated.value" class="text-xs text-ink-500" role="status">
        {{ t('studio.results.reason_partial', { count: formatCount(scan.limit) }) }}
      </p>
    </div>

    <DashboardErrorState
      v-if="listQuery.isError.value && !items.length"
      :title="t('studio.results.load_error')"
      :loading="listQuery.isFetching.value"
      @retry="listQuery.refetch()"
    />

    <div v-else-if="listQuery.isLoading.value" class="flex flex-col gap-2" aria-busy="true">
      <USkeleton v-for="n in 6" :key="n" class="h-[4.5rem] w-full rounded-xl" />
    </div>

    <p v-else-if="!items.length" class="rounded-2xl border border-dashed border-ink-300 bg-ink-50/50 px-6 py-10 text-center text-sm text-ink-600">
      {{ emptyResultsMessage }}
    </p>

    <ul v-else class="overflow-hidden rounded-2xl border border-ink-200/80 bg-white" :class="{ 'opacity-60': listQuery.isPlaceholderData.value }">
      <li
        v-for="(item, index) in items"
        :key="item.id"
        class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink-100 px-4 py-3 last:border-b-0 sm:flex-nowrap sm:px-5"
        :data-testid="`studio-result-${item.id}`"
      >
        <DocThumb :src="item.pages[0]?.after || item.document?.thumbnail_url" :format="item.document?.format" />
        <!-- On a phone the name keeps the whole line; the grade and the actions go under it -->
        <div class="min-w-0 flex-1 basis-[calc(100%-3.125rem)] sm:basis-0">
          <NuxtLink
            v-if="item.document?.id"
            :to="{ name: 'studio-documents-id', params: { id: item.document.id } }"
            class="block truncate text-sm font-semibold text-ink-900 underline-offset-4 hover:text-brand-700 hover:underline"
            dir="auto"
            :title="item.document?.title"
          >{{ item.document?.title }}</NuxtLink>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
            <bdi v-if="item.document?.form_code" class="tabular-nums">{{ item.document.form_code }}</bdi>
            <span v-if="item.changeCount">{{ t('studio.results.changes', { count: item.changeCount }, item.changeCount) }}</span>
          </p>
          <p v-if="item.reasons.length" class="mt-1 flex items-start gap-1 text-xs leading-5" :class="reasonTone(item)">
            <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{{ item.reasons[0] }}</span>
          </p>
          <p v-if="item.notes.length" class="mt-1 flex items-start gap-1 text-xs leading-5 text-ink-500" data-testid="studio-item-notes">
            <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
            <span><span class="sr-only">{{ t('studio.results.note') }}</span> {{ item.notes.join(' · ') }}</span>
          </p>
        </div>

        <GradeBadge :grade="item.grade" :decision="decisionOf(item)" class="ms-[3.125rem] shrink-0 sm:ms-0" />

        <div class="ms-auto flex shrink-0 items-center gap-1 sm:ms-0">
          <UButton
            v-if="item.pages.length"
            class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrows-pointing-out"
            :aria-label="t('studio.results.compare_aria', { title: item.document?.title ?? '' })"
            @click="openViewer(index)"
          >
            <span class="hidden lg:inline">{{ t('studio.results.compare') }}</span>
          </UButton>
          <template v-if="canDecide(item)">
            <UButton
              class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-x-mark"
              :loading="deciding === item.id && decidingKind === 'reject'"
              :disabled="Boolean(deciding)"
              :aria-label="t('studio.results.reject_aria', { title: item.document?.title ?? '' })"
              @click="decide(item, 'reject')"
            />
            <UButton
              color="primary"
              variant="soft"
              size="sm"
              class="text-brand-700 max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
              icon="i-heroicons-check"
              :loading="deciding === item.id && decidingKind === 'approve'"
              :disabled="Boolean(deciding)"
              :aria-label="t('studio.results.approve_aria', { title: item.document?.title ?? '' })"
              @click="decide(item, 'approve')"
            >
              <span class="hidden lg:inline">{{ t('studio.results.approve') }}</span>
            </UButton>
          </template>
        </div>
      </li>
    </ul>

    <div v-if="lastPage > 1" class="flex justify-center">
      <UPagination v-model:page="page" :total="total" :items-per-page="perPage" :sibling-count="1" show-edges />
    </div>
    </template>

    <BeforeAfterViewer
      v-model:open="viewerOpen"
      v-model:index="viewerIndex"
      :items="viewerList"
      :decisions="canReviewRun"
      :deciding="deciding"
      :deciding-kind="decidingKind"
      @decide="decideFromViewer"
    />

    <UModal
      v-model:open="undoOpen"
      :title="t('studio.results.undo_title')"
      :content="{ dir: direction }"
      :ui="{ title: 'text-lg font-semibold text-ink-900' }"
      @after:leave="returnFocusUndoOpen"
    >
      <template #body>
        <div class="flex flex-col gap-3 text-sm leading-6 text-ink-700" data-testid="studio-undo-body">
          <p v-if="restoreCount" class="font-medium text-ink-900">{{ t('studio.results.undo_body', { count: formatCount(restoreCount) }, restoreCount) }}</p>
          <p v-if="withdrawCount" :class="restoreCount ? '' : 'font-medium text-ink-900'">{{ t('studio.results.undo_withdraw', { count: formatCount(withdrawCount) }, withdrawCount) }}</p>
          <p class="flex items-start gap-2">
            <UIcon name="i-heroicons-archive-box" class="mt-0.5 h-5 w-5 shrink-0 text-ink-400" aria-hidden="true" />
            {{ t('studio.results.undo_keep_versions') }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('studio.results.undo_cancel')" @click="undoOpen = false" />
          <UButton
            color="error"
            class="bg-red-700 hover:bg-red-800"
            icon="i-heroicons-arrow-uturn-left"
            :loading="busy === 'rollback'"
            :label="t('studio.results.undo_confirm')"
            data-testid="studio-undo-confirm"
            @click="rollback"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
/**
 * What the run did, document by document. Green is verified by the automatic
 * checks and can be approved in one go; yellow waits for a person; red was not
 * changed, and says why. The whole run can be undone, which moves every
 * document back without deleting the versions it made.
 */
import { computed, ref, watch } from 'vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import BeforeAfterViewer from '~/components/studio/BeforeAfterViewer.vue'
import DocThumb from '~/components/studio/DocThumb.vue'
import GradeBadge from '~/components/studio/GradeBadge.vue'
import GradeCountList from '~/components/studio/run/GradeCountList.vue'
import { readRunItemsWhole, useStudioReasonScan, useStudioRunItems } from '~/composables/studio/useStudioRun'
import { useQuestionShifts } from '~/composables/studio/useQuestionShifts'
import { conflictCount, GRADE_KEYS, GRADE_META, itemDecision, itemReviewable } from '~/lib/studio/run'
import { runCan } from '~/lib/studio/normalize'
import { REASON_PARAMS, reasonScanScopes } from '~/lib/studio/reasons'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { readableMessage, readableServerMessage } from '~/lib/server-message'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

const props = defineProps({
  run: { type: Object, required: true },
  counts: { type: Object, required: true },
  workspaceId: { type: [String, Number], required: true },
  /** `{ decideItem, approveGreen, rollback, retryFailed, refetch }` from `useStudioRun`. */
  actions: { type: Object, required: true },
  busy: { type: String, default: null },
  readOnly: { type: Boolean, default: false },
  /** Beside the library map: the outcome, its counts and what to do next; the list stays on the change's page. */
  docked: { type: Boolean, default: false },
})

const emit = defineEmits(['focus-grade'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const alert = useAlert()

// What an approval or an undo did to the saved questions ("השאלות שלי"), counted fresh before and after.
const shifts = useQuestionShifts(() => props.workspaceId)
const questionShifts = shifts.shifts

const rolledBack = computed(() => props.run.status === 'rolled_back')
/** This visit's undo: how many forms it left at a later change's version (the run itself does not keep it). */
const undoConflicts = ref(0)
const canReviewRun = computed(() => !rolledBack.value && !props.readOnly && runCan(props.run, 'review'))
const canRollback = computed(() => runCan(props.run, 'rollback'))

const outcomeKey = computed(() => (['completed', 'completed_with_issues', 'failed', 'cancelled', 'rolled_back'].includes(props.run.status)
  ? props.run.status
  : 'completed'))

const outcome = computed(() => ({
  completed: { icon: 'i-heroicons-check-badge-solid', tone: 'text-emerald-600' },
  completed_with_issues: { icon: 'i-heroicons-exclamation-triangle-solid', tone: 'text-amber-600' },
  failed: { icon: 'i-heroicons-x-circle-solid', tone: 'text-red-600' },
  cancelled: { icon: 'i-heroicons-pause-circle', tone: 'text-ink-500' },
  rolled_back: { icon: 'i-heroicons-arrow-uturn-left', tone: 'text-ink-500' },
}[outcomeKey.value]))

// Undo puts back the documents whose new version was approved, and withdraws
// the new versions still waiting for approval; nothing else moves.
const restoreCount = computed(() => props.counts.approved || 0)
const withdrawCount = computed(() => props.counts.awaiting_review || 0)
const undoReach = computed(() => restoreCount.value + withdrawCount.value)

// --- Filter and list -----------------------------------------------------------

const filter = ref('all')
const page = ref(1)

const filterOptions = computed(() => [
  { value: 'all', label: t('studio.results.all'), count: props.counts.done },
  ...GRADE_KEYS.map(grade => ({
    value: grade,
    label: t(`studio.grades.${grade}.label`),
    count: props.counts[grade],
    icon: GRADE_META[grade].icon,
    iconClass: { green: 'text-emerald-600', yellow: 'text-amber-600', red: 'text-red-600', unchanged: 'text-ink-400' }[grade],
  })).filter(option => Number(option.count) > 0),
])

function setFilter(value) {
  filter.value = value
  // The reason filters split the documents to check; another tab leaves them.
  if (value !== 'yellow') reason.value = null
  page.value = 1
}

// Why a document to check needs a person: a problem with the file, a legal
// decision, or anything else for a person to look at. Offered once the server says why
// (`qa.reason_codes`). A server that splits the documents to check into the
// three families counts and filters by them; for any other, the yellow list is
// read here and split the same way, so the filters still add up to the 🟡
// count and the result is whole rather than one page's worth.
const reason = ref(null)

const reasonCounts = computed(() => {
  const counts = props.run.counts_by_reason ?? props.run.reason_counts ?? props.counts?.reasons ?? null
  return counts && typeof counts === 'object' ? counts : null
})

// `review` is the API's name for the third family; `review_needed` an earlier one.
const serverReviewCount = computed(() => reasonCounts.value?.review ?? reasonCounts.value?.review_needed)
const serverBuckets = computed(() => reasonCounts.value !== null && serverReviewCount.value !== undefined && serverReviewCount.value !== null)

const scanMode = computed(() => reason.value !== null && !serverBuckets.value)

const scan = useStudioReasonScan(() => props.workspaceId, () => props.run.id, {
  reason,
  scopes: () => reasonScanScopes(),
  enabled: () => !serverBuckets.value && (filter.value === 'all' || filter.value === 'yellow') && (props.counts.yellow ?? 0) > 0,
  eager: true,
  version: () => props.counts.yellow ?? 0,
})

function reasonCount(value) {
  if (serverBuckets.value) {
    const counts = reasonCounts.value
    return {
      legal: counts.legal_review ?? counts.legal,
      review: serverReviewCount.value,
      technical: counts.technical,
    }[value] ?? null
  }
  return scan.counts.value?.[value] ?? null
}

const reasonOptions = computed(() => [
  {
    value: 'legal',
    label: t('studio.results.reason_legal'),
    hint: t('studio.results.reason_legal_hint'),
    icon: 'i-heroicons-scale',
    iconClass: 'text-amber-600',
    active: 'border-amber-300 bg-amber-50 text-amber-900',
    count: reasonCount('legal'),
  },
  {
    value: 'technical',
    label: t('studio.results.reason_technical'),
    hint: t('studio.results.reason_technical_hint'),
    icon: 'i-heroicons-wrench-screwdriver',
    iconClass: 'text-ink-500',
    active: 'border-ink-400 bg-ink-100 text-ink-900',
    count: reasonCount('technical'),
  },
  {
    value: 'review',
    label: t('studio.results.reason_review'),
    hint: t('studio.results.reason_review_hint'),
    icon: 'i-heroicons-hand-raised',
    iconClass: 'text-amber-600',
    active: 'border-amber-300 bg-amber-50 text-amber-900',
    count: reasonCount('review'),
  },
])

/** A reason with no form behind it is not offered (one that is chosen stays, to be let go). */
const shownReasons = computed(() => reasonOptions.value.filter(option => option.count === null || option.count > 0 || reason.value === option.value))

function setReason(value) {
  reason.value = reason.value === value ? null : value
  if (reason.value) filter.value = 'yellow'
  page.value = 1
}

const {
  query: pagedQuery, items: pagedItems, total: pagedTotal, lastPage: pagedLastPage, perPage: pagedPerPage,
} = useStudioRunItems(
  () => props.workspaceId,
  () => props.run.id,
  {
    // "Unchanged" is a status, not a grade the server filters by.
    grade: () => (['green', 'yellow', 'red'].includes(filter.value) ? filter.value : null),
    status: () => (filter.value === 'unchanged' ? 'unchanged' : null),
    reason: () => (reason.value ? REASON_PARAMS[reason.value] : null),
    page,
    enabled: () => !scanMode.value,
  },
)

const SCAN_PAGE_SIZE = 25

const listQuery = computed(() => (scanMode.value ? scan.query : pagedQuery))

const rawItems = computed(() => {
  if (!scanMode.value) return pagedItems.value
  const from = (page.value - 1) * SCAN_PAGE_SIZE
  return scan.items.value.slice(from, from + SCAN_PAGE_SIZE)
})

const total = computed(() => (scanMode.value ? scan.items.value.length : pagedTotal.value))
const lastPage = computed(() => (scanMode.value ? Math.max(1, Math.ceil(scan.items.value.length / SCAN_PAGE_SIZE)) : pagedLastPage.value))
const perPage = computed(() => (scanMode.value ? SCAN_PAGE_SIZE : pagedPerPage.value))

const reasonSeen = ref(false)
watch(pagedItems, (list) => {
  if (!reasonSeen.value && list.some(item => item.reasonCodesKnown)) reasonSeen.value = true
}, { immediate: true })

const reasonSupported = computed(() => reasonCounts.value !== null || reasonSeen.value || reason.value !== null)

// Exactly what "approve all verified" would approve: green documents nobody
// has decided on yet. The grade count also holds the ones already approved.
const { query: greenWaitingQuery, total: greenWaiting } = useStudioRunItems(
  () => props.workspaceId,
  () => props.run.id,
  { status: () => 'green', perPage: 1, enabled: () => canReviewRun.value },
)

const greenToApprove = computed(() => {
  if (greenWaitingQuery.isSuccess.value) return greenWaiting.value
  return Math.max(0, Number(props.counts.green ?? 0) - Number(props.counts.approved ?? 0))
})
const approvedGreenCount = ref(0)
const approvedCount = computed(() => Math.max(Number(props.counts.approved ?? 0), approvedGreenCount.value))
const remainingReviewCount = computed(() => Number(props.counts.awaiting_review ?? props.counts.yellow ?? 0))

/** The forms still waiting for the person's decision (the API's count, else the verified to approve and those to check). */
const undecidedCount = computed(() => {
  const waiting = props.counts.awaiting_review
  if (waiting !== undefined && waiting !== null && Number.isFinite(Number(waiting))) return Number(waiting)
  return greenToApprove.value + Number(props.counts.yellow ?? 0)
})

/**
 * One sentence on what the library holds now: nothing changes in it until a
 * form is approved, and after approvals, how many took the change (and can
 * still be undone), with the forms still waiting for a decision.
 */
const libraryLine = computed(() => {
  if (!canReviewRun.value || !['completed', 'completed_with_issues', 'cancelled'].includes(outcomeKey.value)) return ''
  // The waiting forms are said once: not again when the title already counts them ("נשארו 14 טפסים לבדיקה")
  const titleCounts = outcomeKey.value === 'completed_with_issues' && greenToApprove.value === 0 && remainingReviewCount.value > 0
  const waiting = undecidedCount.value > 0 && !titleCounts ? t('studio.results.library_waiting', { count: formatCount(undecidedCount.value) }, undecidedCount.value) : ''
  if (approvedCount.value > 0) {
    return [t('studio.results.library_applied', { count: formatCount(approvedCount.value) }, approvedCount.value), waiting].filter(Boolean).join(' ')
  }
  if (greenToApprove.value > 0) return t('studio.results.library_unchanged')
  return waiting ? `${t('studio.results.library_unchanged_short')} ${waiting}` : ''
})
const resultTitle = computed(() => {
  if (outcomeKey.value !== 'completed_with_issues') return t(`studio.results.title.${outcomeKey.value}`)
  if (greenToApprove.value > 0) return t('studio.results.title.completed_with_issues')
  if (remainingReviewCount.value > 0) {
    return t('studio.results.title.remaining_review', { count: formatCount(remainingReviewCount.value) }, remainingReviewCount.value)
  }
  if (!Number(props.counts.red ?? 0)) return t('studio.results.title.all_handled')
  return t('studio.results.title.completed_with_issues')
})

const selectedFilterCount = computed(() => {
  if (reason.value) return reasonCount(reason.value)
  if (filter.value === 'all') return props.counts.done
  return props.counts[filter.value]
})

const emptyLooksStale = computed(() => Number(selectedFilterCount.value ?? 0) > 0 && total.value === 0)
const emptyResultsMessage = computed(() => (emptyLooksStale.value ? t('studio.results.empty_library') : t('studio.results.empty_filter')))

const decisions = ref({})

// The server (or the scan) has already kept the reason's documents.
const items = computed(() => rawItems.value
  .map(item => (decisions.value[item.id] ? { ...item, status: decisions.value[item.id] } : item)))

watch(rawItems, () => {
  // Server state has caught up with what was decided here.
  decisions.value = {}
})

function decisionOf(item) {
  return itemDecision(item)
}

/** Red for a failure, amber for a look; an unchanged document is only told. */
function reasonTone(item) {
  if (item.grade === 'red') return 'text-red-800'
  if (item.grade === 'unchanged') return 'text-ink-600'
  return 'text-amber-900'
}

function canDecide(item) {
  return canReviewRun.value && itemReviewable(item)
}

// --- Decisions -----------------------------------------------------------------

const deciding = ref(null)
const decidingKind = ref(null)

function decide(item, kind) {
  if (deciding.value || !canDecide(item)) return Promise.resolve(false)
  deciding.value = item.id
  decidingKind.value = kind

  return props.actions.decideItem(item.id, kind)
    .then(() => {
      decisions.value = { ...decisions.value, [item.id]: kind === 'approve' ? 'approved' : 'rejected' }
      listQuery.value.refetch()
      return true
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.results.decision_error'))
      return false
    })
    .finally(() => {
      deciding.value = null
      decidingKind.value = null
    })
}

const approvedGreen = ref(false)

function approveGreen() {
  shifts.around(() => props.actions.approveGreen())
    .then((response) => {
      approvedGreen.value = true
      const count = Number(response?.approved ?? props.counts.green)
      approvedGreenCount.value = count
      const approved = t('studio.results.approved_count', { count: formatCount(count) }, count)
      // Forms a later change already changed are not approved: said, not left for the person to find.
      // Otherwise no toast: the results already say «✓ אושרו N טפסים» and the library line, which
      // announces it; a toast only repeated them, over «ביטול השינוי כולו» below 1280.
      const conflicts = conflictCount(response)
      if (conflicts) alert.warning(`${approved}. ${t('studio.results.approve_conflicts', { count: formatCount(conflicts) }, conflicts)}`, 9000)
      listQuery.value.refetch()
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.results.decision_error'))
    })
}

// --- Viewer ------------------------------------------------------------------

const viewerOpen = ref(false)
const viewerIndex = ref(0)
const viewerItems = computed(() => items.value.filter(item => item.pages.length))

// The review course walks every document to check in the filter, read whole
// when it starts; the list's own "compare" walks the page in view.
const course = ref(null)
const courseLoading = ref(false)
const viewerList = computed(() => course.value ?? viewerItems.value)

function openViewer(index) {
  const item = items.value[index]
  course.value = null
  viewerIndex.value = Math.max(0, viewerItems.value.findIndex(entry => entry.id === item?.id))
  viewerOpen.value = true
}

function openCourse(list) {
  const stops = list.filter(item => item.pages.length)
  // A form with no page to show cannot be a stop; say how many were left out.
  const skipped = list.length - stops.length
  if (skipped > 0) alert.warning(t('studio.results.course_skipped', { count: formatCount(skipped) }, skipped), 6000)
  if (!stops.length) return
  course.value = stops
  viewerIndex.value = 0
  viewerOpen.value = true
}

/** Beside the map: every document to check, one at a time, whatever the filters. */
function startYellowCourse() {
  if (courseLoading.value) return
  courseLoading.value = true
  readRunItemsWhole(props.workspaceId, props.run.id, { grade: 'yellow' })
    .then(openCourse)
    .catch(() => {
      alert.error(t('studio.results.course_error'))
    })
    .finally(() => {
      courseLoading.value = false
    })
}

function startCourse() {
  if (courseLoading.value) return
  // Without the server's reason buckets, the reason's documents are already all here.
  if (scanMode.value) {
    openCourse(scan.items.value)
    return
  }
  courseLoading.value = true
  readRunItemsWhole(props.workspaceId, props.run.id, {
    grade: 'yellow',
    reason: reason.value ? REASON_PARAMS[reason.value] : undefined,
  })
    .then(openCourse)
    .catch(() => {
      alert.error(t('studio.results.course_error'))
    })
    .finally(() => {
      courseLoading.value = false
    })
}

// Closing the viewer ends the course.
watch(viewerOpen, (open) => {
  if (!open) course.value = null
})

function decideFromViewer(item, kind) {
  decide(item, kind).then((done) => {
    if (!done) return
    // The course is a snapshot: it keeps the decision on its own copy.
    if (course.value) {
      const status = kind === 'approve' ? 'approved' : 'rejected'
      course.value = course.value.map(entry => (entry.id === item.id ? { ...entry, status } : entry))
    }
    if (viewerIndex.value < viewerList.value.length - 1) viewerIndex.value++
  })
}

function retryFailed() {
  props.actions.retryFailed()
    .then((response) => {
      alert.success(readableMessage(response?.message, { locale: locale.value }) || t('studio.results.retry_started'), 5000)
    })
    .catch((cause) => {
      // Nothing left to run again (another tab, or the counts here were
      // behind): read the run again, and the action goes with its reds.
      if ((cause?.data?.code ?? cause?.response?._data?.code) === 'nothing_to_retry') {
        props.actions.refetch?.()
        alert.success(t('studio.results.retry_nothing'), 5000)
        return
      }
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.results.retry_error'))
    })
}

// --- Undo the whole run --------------------------------------------------------

const undoOpen = ref(false)
const returnFocusUndoOpen = useReturnFocus(() => undoOpen.value)

function rollback() {
  shifts.around(() => props.actions.rollback())
    .then((response) => {
      undoOpen.value = false
      // A form a later change already changed keeps that version: «הטפסים חזרו» is not said of it
      const conflicts = conflictCount(response)
      undoConflicts.value = conflicts
      if (conflicts) alert.warning(t('studio.results.undo_done_conflicts', { count: formatCount(conflicts) }, conflicts), 9000)
      else alert.success(t('studio.results.undo_done'), 6000)
      listQuery.value.refetch()
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.results.undo_error'))
    })
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

</script>
