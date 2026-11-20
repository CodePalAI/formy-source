import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { formsApi } from '~/api/forms'
import { readableMessage, readableServerMessage } from '~/lib/server-message'

/**
 * Formy — running and watching a workspace-wide bulk form job.
 *
 * Bulk replace and bulk PDF export are the same shape from the dashboard's
 * point of view: start it, watch a number climb, end up with a result or an
 * error. The difference is one API call each, so the polling, cancellation and
 * teardown live here once.
 */
const POLL_DELAY = 2000

function createJobRunner({ start, status }) {
  const { locale } = useI18n()
  const state = ref('idle')
  const job = shallowRef(null)
  const error = shallowRef(null)
  const busy = computed(() => ['starting', 'running'].includes(state.value))
  const progress = computed(() => job.value?.progress ?? 0)

  let timer = null
  let controller = null
  // Bumped on every stop, and checked after every await. A response that
  // arrives for a run the user has already cancelled must not write to state.
  let generation = 0
  let jobId = null

  function stop() {
    generation++
    clearTimeout(timer)
    controller?.abort()
    timer = null
    controller = null
  }

  function reset() {
    stop()
    state.value = 'idle'
    job.value = null
    error.value = null
    jobId = null
  }

  function poll(workspaceId, token) {
    if (token !== generation) return Promise.resolve()

    return status(workspaceId, jobId, { signal: controller?.signal })
      .then((response) => {
        if (token !== generation) return

        const record = response?.job ?? null
        job.value = record

        if (record?.status === 'completed') {
          state.value = 'completed'
          return
        }

        if (record?.status === 'failed') {
          state.value = 'failed'
          error.value = readableMessage(record.error_message, { locale: locale.value })
          return
        }

        timer = setTimeout(() => poll(workspaceId, token), POLL_DELAY)
      })
      .catch((cause) => {
        if (token !== generation) return
        // An aborted request is a cancellation, not a failure — the user
        // closed the dialog and does not need to be told anything went wrong.
        if (cause?.name === 'AbortError') return
        state.value = 'failed'
        error.value = readableServerMessage(cause, { locale: locale.value })
      })
  }

  function run(workspaceId, payload) {
    stop()
    const token = ++generation
    controller = new AbortController()
    state.value = 'starting'
    error.value = null
    job.value = null

    return start(workspaceId, payload)
      .then((response) => {
        if (token !== generation) return
        jobId = response?.job_id ?? null

        if (!jobId) {
          state.value = 'failed'
          error.value = null
          return
        }

        state.value = 'running'
        job.value = { status: 'pending', progress: 0, processed: 0, total: response?.total ?? 0 }
        return poll(workspaceId, token)
      })
      .catch((cause) => {
        if (token !== generation) return
        if (cause?.name === 'AbortError') return
        state.value = 'failed'
        error.value = readableServerMessage(cause, { locale: locale.value })
      })
  }

  onScopeDispose(stop)

  return { state, job, error, busy, progress, run, reset, stop }
}

/**
 * Find & replace across a workspace's forms.
 *
 * `preview` is separate and deliberately not part of the job runner: it is a
 * synchronous read that must finish before anything is queued, and the whole
 * point of it is that the user sees the matches before a job exists.
 */
export function useBulkTextReplace() {
  const runner = createJobRunner({
    start: (workspaceId, payload) => formsApi.bulkReplace.start(workspaceId, payload),
    status: (workspaceId, jobId, options) => formsApi.bulkReplace.status(workspaceId, jobId, options),
  })

  const preview = (workspaceId, payload) => formsApi.bulkReplace.preview(workspaceId, payload)

  return { ...runner, preview }
}

/** Bulk export of blank forms as print-ready PDFs, delivered as one ZIP. */
export function useBulkPdfExport() {
  return createJobRunner({
    start: (workspaceId, payload) => formsApi.bulkPdf.start(workspaceId, payload),
    status: (workspaceId, jobId, options) => formsApi.bulkPdf.status(workspaceId, jobId, options),
  })
}

/**
 * Adding one standing notice to a workspace's forms.
 *
 * Same shape as replace, including the separate synchronous `preview` — which
 * here answers "how many forms do not already say this" rather than "what will
 * change", because the run is safe to repeat and the user should be told so
 * before they press it a second time.
 */
export function useBulkNotice() {
  const runner = createJobRunner({
    start: (workspaceId, payload) => formsApi.bulkNotice.start(workspaceId, payload),
    status: (workspaceId, jobId, options) => formsApi.bulkNotice.status(workspaceId, jobId, options),
  })

  const preview = (workspaceId, payload) => formsApi.bulkNotice.preview(workspaceId, payload)

  return { ...runner, preview }
}

/**
 * Reversing a bulk run.
 *
 * Takes the id of the run being undone rather than a search term: the server
 * restores the exact snapshots that run created, which is the only way to put
 * back forms whose text legitimately already read the way the replacement did.
 */
export function useBulkUndo() {
  const runner = createJobRunner({
    start: (workspaceId, payload) => formsApi.bulkUndo.start(workspaceId, payload),
    status: (workspaceId, jobId, options) => formsApi.bulkUndo.status(workspaceId, jobId, options),
  })
  return { ...runner, preview: (workspaceId, payload) => formsApi.bulkUndo.preview(workspaceId, payload) }
}
