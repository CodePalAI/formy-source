import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { studioApi } from '~/api/studio'
import { batchEntries, screenEntries } from '~/lib/studio/upload'
import { readableMessage, readableServerMessage } from '~/lib/server-message'

/**
 * Putting an archive into the library, twenty files (and at most 95 MiB) at a time.
 *
 * What it owes the user is an honest list: every file is a row, and every row
 * ends as added or as failed with its reason — including the files that never
 * left the browser because they were the wrong type or too large. "17 files
 * failed" with no names leaves someone comparing two folders by hand.
 *
 * Batches go one after another, not in parallel: thirty concurrent multipart
 * uploads of scanned PDFs is the browser competing with itself, and the API's
 * limiter would refuse the tail anyway.
 */

/** Two whole batches lost in a row means the connection or the session is gone. */
const MAX_CONSECUTIVE_BATCH_FAILURES = 2

export function useStudioUpload({ onBatchSettled } = {}) {
  const { t, locale } = useI18n()
  const rows = ref([])
  const state = ref('idle')
  const error = shallowRef(null)
  const skippedSystem = ref(0)
  const overflow = ref(0)

  let generation = 0
  let nextKey = 0
  let stopRequested = false

  const counts = computed(() => rows.value.reduce((totals, row) => {
    totals[row.status] = (totals[row.status] ?? 0) + 1
    return totals
  }, { waiting: 0, uploading: 0, added: 0, failed: 0, cancelled: 0 }))

  const total = computed(() => rows.value.length)
  const settled = computed(() => counts.value.added + counts.value.failed + counts.value.cancelled)
  const progress = computed(() => (total.value === 0 ? 0 : Math.round((settled.value / total.value) * 100)))
  const busy = computed(() => state.value === 'uploading')
  const failedRows = computed(() => rows.value.filter(row => row.status === 'failed'))
  const retryable = computed(() => rows.value.filter(row => row.status === 'failed' && row.file && row.retryable))

  function update(key, patch) {
    rows.value = rows.value.map(row => (row.key === key ? { ...row, ...patch } : row))
  }

  function track(entry, patch = {}) {
    const row = {
      key: `upload-${nextKey++}`,
      name: entry.file?.name ?? entry.name ?? '',
      path: entry.path ?? '',
      file: entry.file ?? null,
      status: 'waiting',
      error: null,
      retryable: true,
      documentId: null,
      ...patch,
    }
    rows.value = [...rows.value, row]
    return row
  }

  function reasonMessage(reason) {
    return t(`studio.upload.reasons.${reason}`)
  }

  function uploadBatch(workspaceId, batch, token) {
    batch.forEach(row => update(row.key, { status: 'uploading', error: null }))

    return studioApi.documents.upload(workspaceId, batch.map(row => ({ file: row.file, path: row.path })))
      .then((response) => {
        if (token !== generation) return true

        const accepted = Array.isArray(response?.accepted) ? response.accepted : []
        const rejected = Array.isArray(response?.rejected) ? response.rejected : []
        const answered = new Set()

        accepted.forEach((item, position) => {
          const index = Number.isInteger(item?.index) ? item.index : position
          const row = batch[index]
          if (!row) return
          answered.add(index)
          update(row.key, {
            status: 'added',
            documentId: item?.document?.id ?? item?.id ?? null,
            file: null,
          })
        })

        rejected.forEach((item, position) => {
          const index = Number.isInteger(item?.index) ? item.index : accepted.length + position
          const row = batch[index]
          if (!row) return
          answered.add(index)
          update(row.key, {
            status: 'failed',
            retryable: false,
            error: readableMessage(item?.message, { locale: locale.value }) || reasonMessage('server'),
          })
        })

        // A row the server neither accepted nor refused did not arrive.
        batch.forEach((row, index) => {
          if (!answered.has(index)) update(row.key, { status: 'failed', error: reasonMessage('lost') })
        })

        return true
      })
      .catch((cause) => {
        if (token !== generation) return true
        const message = readableServerMessage(cause, { locale: locale.value }) || reasonMessage('server')
        batch.forEach(row => update(row.key, { status: 'failed', error: message }))
        return false
      })
  }

  function send(workspaceId, pending) {
    const token = ++generation
    stopRequested = false
    state.value = 'uploading'
    error.value = null

    let consecutiveFailures = 0

    const batches = batchEntries(pending)

    return batches
      .reduce((chain, batch) => chain.then(() => {
        if (token !== generation) return
        if (stopRequested || consecutiveFailures >= MAX_CONSECUTIVE_BATCH_FAILURES) {
          batch.forEach(row => update(row.key, {
            status: stopRequested ? 'cancelled' : 'failed',
            error: stopRequested ? null : reasonMessage('halted'),
          }))
          return
        }

        return uploadBatch(workspaceId, batch, token).then((ok) => {
          consecutiveFailures = ok ? 0 : consecutiveFailures + 1
          if (ok) onBatchSettled?.()
        })
      }), Promise.resolve())
      .then(() => {
        if (token !== generation) return
        if (consecutiveFailures >= MAX_CONSECUTIVE_BATCH_FAILURES) error.value = reasonMessage('halted')
        state.value = stopRequested ? 'stopped' : 'done'
        onBatchSettled?.()
      })
  }

  /** Screen and send a drop or a picker's selection. */
  function start(workspaceId, entries) {
    if (!workspaceId || busy.value) return Promise.resolve()

    const screened = screenEntries(entries)
    skippedSystem.value += screened.skipped
    overflow.value += screened.overflow

    screened.rejected.forEach((item) => {
      track({ name: item.name, path: item.path }, {
        status: 'failed',
        retryable: false,
        error: reasonMessage(item.reason),
      })
    })

    const pending = screened.accepted.map(entry => track(entry))

    if (pending.length === 0) {
      state.value = rows.value.length ? 'done' : 'idle'
      return Promise.resolve()
    }

    return send(workspaceId, pending)
  }

  function retry(workspaceId) {
    if (!workspaceId || busy.value) return Promise.resolve()
    const again = retryable.value
    if (!again.length) return Promise.resolve()
    again.forEach(row => update(row.key, { status: 'waiting', error: null }))
    return send(workspaceId, again.map(row => rows.value.find(current => current.key === row.key)))
  }

  /** Lets the batch in flight finish; nothing after it is sent. */
  function stop() {
    if (busy.value) stopRequested = true
  }

  function reset() {
    generation++
    rows.value = []
    state.value = 'idle'
    error.value = null
    skippedSystem.value = 0
    overflow.value = 0
    stopRequested = false
  }

  onScopeDispose(() => {
    generation++
  })

  return {
    rows,
    state,
    error,
    busy,
    counts,
    total,
    settled,
    progress,
    failedRows,
    retryable,
    skippedSystem,
    overflow,
    start,
    retry,
    stop,
    reset,
  }
}
