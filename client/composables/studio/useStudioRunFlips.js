import { computed, onScopeDispose, ref, toValue, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeItem, normalizePage, normalizeProgress, normalizeRun } from '~/lib/studio/normalize'
import { isFinishedStatus } from '~/lib/studio/run'

const RUNS_POLL_MS = 5000
const PROGRESS_POLL_MS = 2000
const ITEMS_PER_PAGE = 100
const ITEMS_MAX_PAGES = 20

/** A run's item as a map cell: its grade once done, else still in progress. */
export function cellGrade(item) {
  if (!item) return null
  if (item.status === 'pending' || item.status === 'processing') return 'processing'
  if (['green', 'yellow', 'red'].includes(item.grade)) return item.grade
  return null
}

/**
 * The request running now, as the map shows it: each form turns to its grade
 * the moment its result lands. All items are read once when the run is
 * found; from then on the cheap progress poll's recent items are enough.
 * A finished run keeps its grades on the map until it is put away.
 */
export function useStudioRunFlips(workspaceId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)

  const runsQuery = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'runs', { page: 1 }]),
    queryFn: ({ signal }) => studioApi.runs.list(wsId.value, { page: 1 }, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    refetchInterval: RUNS_POLL_MS,
    refetchIntervalInBackground: false,
  })

  const running = computed(() => normalizePage(runsQuery.data.value).items.map(normalizeRun).filter(Boolean).find(run => run.status === 'running') ?? null)

  const run = ref(null)
  const grades = ref(new Map())
  const counts = ref(null)
  const dismissed = ref(new Set())
  let timer = null
  let generation = 0

  function stop() {
    generation += 1
    clearTimeout(timer)
    timer = null
  }

  function loadItems(runId, token) {
    const read = page => studioApi.runs.items(wsId.value, runId, { page, per_page: ITEMS_PER_PAGE })
    return read(1).then((first) => {
      const last = Math.min(normalizePage(first).lastPage, ITEMS_MAX_PAGES)
      const rest = []
      for (let page = 2; page <= last; page += 1) rest.push(read(page))
      return Promise.all(rest).then((pages) => {
        if (token !== generation) return
        const next = new Map()
        ;[first, ...pages].forEach((page) => {
          normalizePage(page).items.map(normalizeItem).filter(Boolean).forEach((item) => {
            const grade = cellGrade(item)
            const id = String(item.document_id ?? item.document?.id ?? '')
            if (id && grade) next.set(id, grade)
          })
        })
        grades.value = next
      })
    })
  }

  function poll(runId, token) {
    timer = setTimeout(() => {
      if (token !== generation) return
      studioApi.runs.progress(wsId.value, runId)
        .then((response) => {
          if (token !== generation) return
          const progress = normalizeProgress(response)
          counts.value = progress?.counts ?? counts.value
          const next = new Map(grades.value)
          ;(response?.recent ?? []).map(normalizeItem).filter(Boolean).forEach((item) => {
            const grade = cellGrade(item)
            const id = String(item.document_id ?? item.document?.id ?? '')
            if (id && grade) next.set(id, grade)
            else if (id && !grade) next.delete(id)
          })
          grades.value = next
          if (progress && isFinishedStatus(progress.status)) {
            run.value = { ...run.value, status: progress.status }
            return loadItems(runId, token)
          }
          poll(runId, token)
        })
        .catch(() => {
          if (token === generation) poll(runId, token)
        })
    }, PROGRESS_POLL_MS)
  }

  function track(next) {
    stop()
    const token = generation
    run.value = next
    counts.value = next.counts ?? null
    grades.value = new Map()
    // The progress poll goes on either way; its recent items fill the map in.
    loadItems(next.id, token)
      .catch(() => {})
      .finally(() => {
        if (token === generation) poll(next.id, token)
      })
  }

  watch(running, (next) => {
    if (!next || next.id === run.value?.id || dismissed.value.has(next.id)) return
    track(next)
  }, { immediate: true })

  /** Takes the run's grades off the map. */
  function dismiss() {
    if (run.value?.id) dismissed.value = new Set([...dismissed.value, run.value.id])
    stop()
    run.value = null
    grades.value = new Map()
    counts.value = null
  }

  /** Puts a run taken off the map back on it (`{ id, status, counts }`), finished meanwhile or not. */
  function restore(record) {
    if (!record?.id) return
    const next = new Set(dismissed.value)
    next.delete(record.id)
    dismissed.value = next
    if (run.value?.id !== record.id) track(record)
  }

  onScopeDispose(stop)

  return {
    run,
    grades: computed(() => (run.value ? grades.value : null)),
    counts,
    finished: computed(() => Boolean(run.value) && isFinishedStatus(run.value.status)),
    dismiss,
    restore,
  }
}
