import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { formsApi } from '~/api/forms'
import { validateAiDocument } from '~/composables/forms/useAiDocumentReader'
import { readableMessage, readableServerMessage } from '~/lib/server-message'

/**
 * Formy — turning an archive of printable documents into forms.
 *
 * The single-document reader is a conversation: upload a scan, read what came
 * back, adjust, generate. An organisation arriving with six hundred PDFs and
 * Word files cannot have that conversation six hundred times, so this runs the
 * same read headlessly and in batches.
 *
 * What it owes the user is an honest picture of a long job: which files are
 * waiting, which are being read, which became forms, and — the part that
 * matters most — exactly which ones did not, by name, so the remainder can be
 * retried without starting again.
 */

/** Files per upload. Mirrors `AiImportDocumentsRequest::MAX_FILES`. */
export const IMPORT_BATCH_SIZE = 20

/**
 * Sent in a single drop. Not a limit on what can be imported — the archive is
 * uploaded batch after batch — but a drop of several thousand files would put
 * the browser's own file handling in trouble long before we reached the server.
 */
export const IMPORT_MAX_FILES = 600

const POLL_DELAY_MS = 3000

/**
 * A read that has been running longer than this is treated as lost.
 *
 * Counted from when the server first reports the document as being read, not
 * from its upload: in a large archive a document can wait in the queue behind
 * hundreds of others, and that wait is not a failure. The worker's own 600s
 * ceiling for a long document read in parts, plus a minute for the result to
 * be saved and seen. Ending a file early would report a failure for a read
 * that is still running and about to produce a form.
 */
export const DOCUMENT_TIMEOUT_MS = 11 * 60 * 1000

export function useBulkFormImport() {
  const { locale } = useI18n()
  const documents = ref([])
  const state = ref('idle')
  const error = shallowRef(null)

  let generation = 0
  let timer = null
  let nextKey = 0

  const busy = computed(() => ['uploading', 'reading'].includes(state.value))

  const counts = computed(() => documents.value.reduce((totals, doc) => {
    totals[doc.status] = (totals[doc.status] ?? 0) + 1
    return totals
  }, {}))

  const done = computed(() => (counts.value.imported ?? 0) + (counts.value.failed ?? 0))
  const total = computed(() => documents.value.length)
  const progress = computed(() => (total.value === 0 ? 0 : Math.round(done.value / total.value * 100)))
  const imported = computed(() => documents.value.filter(doc => doc.status === 'imported'))
  const failed = computed(() => documents.value.filter(doc => doc.status === 'failed'))

  function stop() {
    generation++
    clearTimeout(timer)
    timer = null
  }

  function reset() {
    stop()
    documents.value = []
    state.value = 'idle'
    error.value = null
  }

  /**
   * Screen a drop before anything is uploaded.
   *
   * Every rejection is kept and shown rather than silently dropped: told "14 of
   * 600 files were skipped" with no names, the only thing anybody can do is
   * compare two lists by hand.
   */
  function select(files, maxBytes) {
    const accepted = []
    const rejected = []

    Array.from(files ?? []).slice(0, IMPORT_MAX_FILES).forEach((file) => {
      const problem = validateAiDocument(file, maxBytes)

      if (problem) {
        rejected.push({ name: file.name, reason: problem })
      } else {
        accepted.push(file)
      }
    })

    return { accepted, rejected, skipped: Math.max(0, (files?.length ?? 0) - IMPORT_MAX_FILES) }
  }

  function chunk(files) {
    const batches = []

    for (let index = 0; index < files.length; index += IMPORT_BATCH_SIZE) {
      batches.push(files.slice(index, index + IMPORT_BATCH_SIZE))
    }

    return batches
  }

  function track(file) {
    const entry = {
      key: `doc-${nextKey++}`,
      name: file.name,
      status: 'pending',
      completionId: null,
      form: null,
      error: null,
      report: null,
      refusal: null,
      startedAt: null,
    }

    documents.value = [...documents.value, entry]

    return entry
  }

  function update(key, patch) {
    documents.value = documents.value.map(doc => (doc.key === key ? { ...doc, ...patch } : doc))
  }

  /**
   * Upload one batch and attach its completion ids to the rows already on
   * screen.
   *
   * Matched back by position rather than by name: an archive genuinely contains
   * several files called `form.pdf` in different folders, and matching those by
   * name would attach a result to the wrong row.
   */
  function upload(workspaceId, batch, entries, token) {
    return formsApi.bulkImport.start(workspaceId, batch)
      .then((response) => {
        if (token !== generation) return

        const accepted = response?.accepted ?? []
        const rejected = response?.rejected ?? []

        accepted.forEach((item, index) => {
          const entry = entries[index]
          if (!entry) return
          update(entry.key, {
            status: 'reading',
            completionId: item.completion_id,
          })
        })

        // The server rejects per file — a spent AI allowance, most often — and
        // names each one, so the rows it could not take are ended here rather
        // than left reading forever.
        rejected.forEach((item, index) => {
          const entry = entries[accepted.length + index]
          if (!entry) return
          update(entry.key, { status: 'failed', error: readableMessage(item.message, { locale: locale.value }) })
        })

        entries.slice(accepted.length + rejected.length).forEach((entry) => {
          update(entry.key, { status: 'failed', error: null })
        })
      })
      .catch((cause) => {
        if (token !== generation) return
        if (cause?.name === 'AbortError') return

        const message = readableServerMessage(cause, { locale: locale.value })
        entries.forEach(entry => update(entry.key, { status: 'failed', error: message }))
      })
  }

  function poll(workspaceId, token) {
    if (token !== generation) return Promise.resolve()

    const waiting = documents.value.filter(doc => doc.status === 'reading' && doc.completionId)

    if (waiting.length === 0) {
      state.value = 'completed'
      return Promise.resolve()
    }

    // Only the first batch's worth is asked about at a time: the status route
    // is bounded by the same cap as an upload, and the rest are still queued
    // behind these anyway.
    const asking = waiting.slice(0, IMPORT_BATCH_SIZE)

    return formsApi.bulkImport.status(workspaceId, asking.map(doc => doc.completionId))
      .then((response) => {
        if (token !== generation) return

        const byId = new Map((response?.documents ?? []).map(item => [item.completion_id, item]))

        asking.forEach((doc) => {
          const record = byId.get(doc.completionId)

          if (!record) return

          if (record.status === 'completed') {
            // A read can succeed and still leave no form — the API keeps the
            // paid transcription rather than failing the job. Reported as a
            // failure here because from the user's side no form arrived. A
            // form the plan refused is named as such, with its count, because
            // that one has a way forward.
            update(doc.key, record.form
              ? { status: 'imported', form: record.form, report: record.import_report ?? null }
              : { status: 'failed', error: null, refusal: record.import_refusal ?? null })
            return
          }

          if (record.status === 'failed') {
            update(doc.key, { status: 'failed', error: readableMessage(record.error, { locale: locale.value }) })
            return
          }

          if (record.status === 'processing' && !doc.startedAt) {
            update(doc.key, { startedAt: Date.now() })
            return
          }

          if (doc.startedAt && Date.now() - doc.startedAt > DOCUMENT_TIMEOUT_MS) {
            update(doc.key, { status: 'failed', error: null })
          }
        })

        timer = setTimeout(() => poll(workspaceId, token), POLL_DELAY_MS)
      })
      .catch((cause) => {
        if (token !== generation) return
        if (cause?.name === 'AbortError') return

        // A dropped poll is not a failed import: the reads continue on the
        // server. Kept going rather than ending the run under the user.
        error.value = readableServerMessage(cause, { locale: locale.value })
        timer = setTimeout(() => poll(workspaceId, token), POLL_DELAY_MS)
      })
  }

  /**
   * Run the whole import.
   *
   * Batches are uploaded one after another rather than all at once: twenty
   * parallel multipart uploads of 15MB documents is the browser competing with
   * itself, and the server's own limiter would reject the tail anyway.
   */
  function run(workspaceId, files) {
    stop()
    const token = ++generation

    documents.value = []
    error.value = null
    state.value = 'uploading'

    const batches = chunk(files)

    const uploads = batches.reduce((chain, batch) => chain.then(() => {
      if (token !== generation) return
      const entries = batch.map(track)
      return upload(workspaceId, batch, entries, token)
    }), Promise.resolve())

    return uploads
      .then(() => {
        if (token !== generation) return
        state.value = 'reading'
        return poll(workspaceId, token)
      })
      .catch((cause) => {
        if (token !== generation) return
        state.value = 'failed'
        error.value = readableServerMessage(cause, { locale: locale.value })
      })
  }

  onScopeDispose(stop)

  return {
    documents,
    state,
    error,
    busy,
    counts,
    total,
    done,
    progress,
    imported,
    failed,
    select,
    run,
    reset,
    stop,
  }
}
