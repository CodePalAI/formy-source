import { computed, ref, toValue, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeItem, normalizeOccurrence, normalizePage, normalizeProgress, normalizeRun } from '~/lib/studio/normalize'
import { isFinishedStatus, runPhase } from '~/lib/studio/run'
import { mergeReasonItems, REASON_FILTERS, reasonBucket } from '~/lib/studio/reasons'

const PLANNING_POLL_MS = 1500
const PROGRESS_POLL_MS = 2000
const CLASSIFYING_POLL_MS = 2500

/**
 * One run of the studio: its plan, its progress and its results.
 *
 * The page polls only what can change while it is open — the plan while it is
 * being written, the cheap progress endpoint while documents are processed —
 * and stops polling when the run is waiting for a person or has finished.
 */
export function useStudioRun(workspaceId, runId) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(runId) ?? null)
  const runKey = computed(() => ['studio', wsId.value, 'run', id.value])

  const query = useQuery({
    queryKey: runKey,
    queryFn: ({ signal }) => studioApi.runs.get(wsId.value, id.value, { signal }),
    enabled: computed(() => Boolean(wsId.value && id.value)),
    refetchInterval: (current) => {
      const run = normalizeRun(current?.state?.data)
      if (!run) return false
      const phase = runPhase(run)
      if (phase === 'planning') return PLANNING_POLL_MS
      if (run.preview?.status === 'running' || run.status === 'previewing') return PLANNING_POLL_MS
      return false
    },
    retry: (count, cause) => count < 2 && Number(cause?.status ?? cause?.statusCode) !== 404,
  })

  const run = computed(() => normalizeRun(query.data.value))
  const phase = computed(() => runPhase(run.value))
  const notFound = computed(() => {
    const status = Number(query.error.value?.status ?? query.error.value?.statusCode)
    return status === 404 || status === 403
  })

  const progressQuery = useQuery({
    queryKey: computed(() => [...runKey.value, 'progress']),
    queryFn: ({ signal }) => studioApi.runs.progress(wsId.value, id.value, { signal }),
    enabled: computed(() => phase.value === 'running'),
    refetchInterval: PROGRESS_POLL_MS,
    refetchIntervalInBackground: false,
  })

  const progress = computed(() => (progressQuery.data.value ? normalizeProgress(progressQuery.data.value) : null))

  /** Counts from the freshest source: the progress poll while running. */
  const counts = computed(() => (phase.value === 'running' && progress.value ? progress.value.counts : run.value?.counts))

  /** Lists elsewhere in the studio that show this run or its documents. */
  function invalidateStudio(...scopes) {
    scopes.forEach(scope => queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, scope] }))
  }

  // The progress poll is the first to see the run finish; the run record and
  // its result lists are then fetched once, rather than polled throughout.
  watch(() => progress.value?.status, (status) => {
    if (status && isFinishedStatus(status)) {
      queryClient.invalidateQueries({ queryKey: runKey.value })
      invalidateStudio('documents', 'document', 'runs')
    }
  })

  function store(response) {
    const next = normalizeRun(response)
    if (next) queryClient.setQueryData(runKey.value, response?.run ? response : { run: response })
    return next
  }

  const pending = ref(null)

  function act(name, call) {
    pending.value = name
    return call()
      .finally(() => {
        if (pending.value === name) pending.value = null
      })
  }

  // A changed policy re-suggests every legal occurrence on the server, and a
  // changed rule indexes them again, so the review list is read back too.
  function updatePlan(changes) {
    return studioApi.runs.updatePlan(wsId.value, id.value, changes).then((response) => {
      const next = store(response)
      queryClient.invalidateQueries({ queryKey: [...runKey.value, 'occurrences'] })
      return next
    })
  }

  /**
   * The preview is built in the background (202 with the run); the run record
   * then polls until `preview.status` is ready. A synchronous answer with the
   * items themselves is returned as they are.
   */
  function requestPreview(payload = {}) {
    return act('preview', () => studioApi.runs.preview(wsId.value, id.value, payload)
      .then((response) => {
        if (response?.run) store(response)
        const items = Array.isArray(response?.items) ? response.items.map(normalizeItem).filter(Boolean) : null
        queryClient.invalidateQueries({ queryKey: runKey.value })
        return items
      }))
  }

  // Starting and stopping change what the page shows, so the run is read back
  // even when the response carries no run record (a bare 202).
  function start({ notifyEmail, answers, planHash }) {
    return act('start', () => studioApi.runs.start(wsId.value, id.value, { notifyEmail, answers, planHash })
      .then((response) => {
        const next = store(response)
        queryClient.invalidateQueries({ queryKey: runKey.value })
        invalidateStudio('runs')
        return next
      }))
  }

  function cancel() {
    return act('cancel', () => studioApi.runs.cancel(wsId.value, id.value)
      .then((response) => {
        const next = store(response)
        queryClient.invalidateQueries({ queryKey: runKey.value })
        invalidateStudio('runs')
        return next
      }))
  }

  function retryFailed() {
    return act('retry_failed', () => studioApi.runs.retryFailed(wsId.value, id.value)
      .then((response) => {
        store(response)
        queryClient.invalidateQueries({ queryKey: runKey.value })
        queryClient.invalidateQueries({ queryKey: [...runKey.value, 'items'] })
        invalidateStudio('runs')
        return response
      }))
  }

  // An approval makes the new version current, so the library, the document
  // pages and the request history all change with the results.
  // An approved, rejected or undone document changes what the saved questions
  // count ("השאלות שלי"), so they are counted again too.
  function invalidateResults() {
    queryClient.invalidateQueries({ queryKey: runKey.value })
    queryClient.invalidateQueries({ queryKey: [...runKey.value, 'items'] })
    invalidateStudio('documents', 'document', 'runs', 'checks')
  }

  function approveGreen() {
    return act('approve_green', () => studioApi.runs.approveGreen(wsId.value, id.value)
      .then((response) => {
        if (response?.run) store(response)
        invalidateResults()
        return response
      }))
  }

  function rollback() {
    return act('rollback', () => studioApi.runs.rollback(wsId.value, id.value)
      .then((response) => {
        store(response)
        invalidateResults()
        return response
      }))
  }

  function decideItem(itemId, decision) {
    const call = decision === 'approve'
      ? studioApi.runs.approveItem(wsId.value, id.value, itemId)
      : studioApi.runs.rejectItem(wsId.value, id.value, itemId)

    return call.then((response) => {
      const item = normalizeItem(response)
      queryClient.invalidateQueries({ queryKey: runKey.value })
      invalidateStudio('documents', 'document', 'runs', 'checks')
      return item
    })
  }

  return {
    query,
    run,
    phase,
    notFound,
    progress,
    progressQuery,
    counts,
    pending,
    refetch: () => query.refetch(),
    updatePlan,
    requestPreview,
    start,
    cancel,
    retryFailed,
    approveGreen,
    rollback,
    decideItem,
    invalidateResults,
  }
}

/** The results list of a finished (or running) run, filtered by grade. */
export function useStudioRunItems(workspaceId, runId, filters = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(runId) ?? null)
  const params = computed(() => ({
    grade: toValue(filters.grade) || undefined,
    status: toValue(filters.status) || undefined,
    reason: toValue(filters.reason) || undefined,
    page: toValue(filters.page) || 1,
    per_page: toValue(filters.perPage) || undefined,
  }))

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'run', id.value, 'items', params.value]),
    queryFn: ({ signal }) => studioApi.runs.items(wsId.value, id.value, params.value, { signal }),
    enabled: computed(() => Boolean(wsId.value && id.value) && toValue(filters.enabled ?? true) !== false),
    placeholderData: previous => previous,
    refetchInterval: () => toValue(filters.poll) || false,
  })

  const pageData = computed(() => normalizePage(query.data.value))

  return {
    query,
    items: computed(() => pageData.value.items.map(normalizeItem).filter(Boolean)),
    total: computed(() => pageData.value.total),
    lastPage: computed(() => pageData.value.lastPage),
    perPage: computed(() => pageData.value.perPage),
  }
}

const WHOLE_PER_PAGE = 100
const WHOLE_MAX_PAGES = 5
// A run reaches at most 2,000 documents (`runs.max_documents`).
const RUN_MAX_PAGES = 20

/** One results list read whole, page by page, up to `maxPages` of 100; `truncated` says it went on. */
function readWholeList(workspaceId, runId, params, signal, maxPages = WHOLE_MAX_PAGES) {
  const read = page => studioApi.runs.items(workspaceId, runId, { ...params, page, per_page: WHOLE_PER_PAGE }, { signal })
    .then(normalizePage)

  return read(1).then((first) => {
    const last = Math.min(first.lastPage, maxPages)
    const rest = []
    for (let page = 2; page <= last; page += 1) rest.push(read(page))
    return Promise.all(rest).then(pages => ({
      items: [first, ...pages].flatMap(page => page.items),
      truncated: first.lastPage > maxPages,
    }))
  })
}

/**
 * Every document of one results filter (`{ grade, status, reason }`), not one
 * page of it, up to a whole run's 2,000: the review course is numbered across
 * all of them.
 */
export function readRunItemsWhole(workspaceId, runId, params) {
  return readWholeList(workspaceId, runId, params, undefined, RUN_MAX_PAGES)
    .then(list => list.items.map(normalizeItem).filter(Boolean))
}

/**
 * The documents behind the review-reason filters, for a server that tags items
 * with `qa.reason_codes` but does not split them into the three families: each
 * list in `scopes` (see `reasonScanScopes`) is read whole, up to 500 items,
 * and sorted here. `items` are the chosen reason's documents, `counts` each
 * family's; `truncated` says a list was longer than that. `eager` reads before
 * a reason is chosen, so the filters can show their counts, and a new
 * `version` (the yellow count, while a run goes on) reads again.
 */
export function useStudioReasonScan(workspaceId, runId, { reason, scopes, enabled = true, eager = false, version = null }) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(runId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'run', id.value, 'items', 'reason-scan', toValue(scopes), toValue(version)]),
    queryFn: ({ signal }) => Promise.all(toValue(scopes).map(scope => readWholeList(wsId.value, id.value, scope, signal)))
      .then(lists => ({
        items: lists.flatMap(list => list.items),
        truncated: lists.some(list => list.truncated),
      })),
    enabled: computed(() => Boolean(wsId.value && id.value && (toValue(reason) || toValue(eager))) && toValue(enabled) !== false),
    placeholderData: previous => previous,
  })

  const all = computed(() => (query.data.value?.items ?? []).map(normalizeItem).filter(Boolean))

  return {
    query,
    items: computed(() => mergeReasonItems(all.value, toValue(reason))),
    counts: computed(() => {
      if (!query.isSuccess.value) return null
      const counts = Object.fromEntries(REASON_FILTERS.map(filter => [filter, 0]))
      all.value.forEach((item) => { counts[reasonBucket(item)] += 1 })
      return counts
    }),
    truncated: computed(() => query.data.value?.truncated === true),
    limit: WHOLE_PER_PAGE * WHOLE_MAX_PAGES,
  }
}

/** The occurrences that need judgment, for the plan's review panel. */
export function useStudioOccurrences(workspaceId, runId, filters = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(runId) ?? null)
  const params = computed(() => ({
    class: toValue(filters.contextClass) || undefined,
    decision: toValue(filters.decision) || undefined,
    page: toValue(filters.page) || 1,
    per_page: toValue(filters.perPage) || undefined,
  }))

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'run', id.value, 'occurrences', params.value]),
    queryFn: ({ signal }) => studioApi.runs.occurrences(wsId.value, id.value, params.value, { signal }),
    enabled: computed(() => Boolean(wsId.value && id.value) && toValue(filters.enabled ?? true) !== false),
    placeholderData: previous => previous,
    staleTime: 10_000,
    retry: (count, cause) => count < 1 && Number(cause?.status ?? cause?.statusCode) !== 404,
    // Suggestions arrive while the classifier works through the occurrences.
    refetchInterval: current => (current?.state?.data?.status === 'classifying' ? CLASSIFYING_POLL_MS : false),
  })

  const pageData = computed(() => normalizePage(query.data.value))

  return {
    query,
    occurrences: computed(() => pageData.value.items.map(normalizeOccurrence)),
    summary: computed(() => query.data.value?.summary ?? null),
    status: computed(() => query.data.value?.status ?? null),
    total: computed(() => pageData.value.total),
    lastPage: computed(() => pageData.value.lastPage),
    perPage: computed(() => pageData.value.perPage),
    unavailable: computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode) === 404),
  }
}
