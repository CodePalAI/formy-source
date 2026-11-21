import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { formsApi } from '~/api/forms'
import { generatedExportDownload, normalizeExportError, parseExportResponse } from '~/lib/forms/submissionExport'

const POLL_DELAY = 3000

export function useSubmissionExport({ downloadPdf }) {
  const state = ref('config')
  const progress = ref(null)
  const error = shallowRef(null)
  const download = shallowRef(null)
  const request = shallowRef(null)
  const busy = computed(() => ['starting', 'queued', 'processing'].includes(state.value))
  let timer = null
  let controller = null
  let generation = 0
  let jobId = null
  let objectUrl = null

  function clearDownload() {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = null
    download.value = null
  }

  function stop() {
    generation++
    clearTimeout(timer)
    controller?.abort()
    timer = null
  }

  function reset() {
    stop()
    clearDownload()
    state.value = 'config'
    progress.value = null
    error.value = null
    request.value = null
    jobId = null
  }

  function saveAgain() {
    if (!download.value) return
    const link = document.createElement('a')
    link.href = download.value.url
    link.download = download.value.filename
    // Signed archives go to the browser download manager, never into RAM or
    // the current tab. The visible link remains available if this is blocked.
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  function fail(cause, token) {
    if (token !== generation) return
    state.value = 'failed'
    error.value = cause
  }

  function complete(delivery, token) {
    if (token !== generation) return
    download.value = delivery
    state.value = 'completed'
    progress.value = 100
    // A blocked synthetic click doesn't undo successful generation.
    Promise.resolve().then(saveAgain).catch(() => {})
  }

  function poll(token) {
    if (token !== generation) return Promise.resolve()
    return formsApi.submissions.exportStatus(request.value.context.form.id, jobId, { signal: controller.signal })
      .then(response => {
        if (token !== generation) return
        if (response.status === 'completed') {
          complete(generatedExportDownload(response, request.value.context, request.value.format), token)
        } else if (response.status === 'failed') {
          jobId = null
          throw Object.assign(new Error('export_job_failed'), { data: { message: response.error_message } })
        } else if (['queued', 'processing'].includes(response.status)) {
          state.value = response.status
          progress.value = typeof response.progress === 'number' && Number.isFinite(response.progress)
            ? Math.min(100, Math.max(0, response.progress)) : null
          timer = setTimeout(() => poll(token), POLL_DELAY)
        } else {
          throw new Error('invalid_export_response')
        }
      })
      .catch(cause => fail(cause, token))
  }

  function start(nextRequest = request.value) {
    if (busy.value || !nextRequest) return Promise.resolve()
    stop()
    clearDownload()
    request.value = JSON.parse(JSON.stringify(nextRequest))
    state.value = 'starting'
    error.value = null
    progress.value = null
    jobId = null
    controller = new AbortController()
    const token = generation
    const { context, format, payload } = request.value
    if (format === 'pdf') {
      return Promise.resolve().then(() => downloadPdf(context.form, context.submission))
        .then(result => {
          if (token !== generation) return
          // PDF's existing delivery may be a print dialog, not a saved file.
          state.value = result === 'print' ? 'print' : 'pdf'
        })
        .catch(cause => fail(cause, token))
    }
    return formsApi.submissions.exportDownload(context.form.id, payload, { signal: controller.signal })
      .then(response => parseExportResponse(response, context, format))
      .then(result => {
        if (token !== generation) return
        if (result.kind === 'job') {
          jobId = result.jobId
          state.value = 'queued'
          return poll(token)
        }
        objectUrl = URL.createObjectURL(result.blob)
        complete({ url: objectUrl, filename: result.filename }, token)
      })
      .catch(cause => normalizeExportError(cause).then(normalized => fail(normalized, token)))
  }

  function retry() {
    if (busy.value) return Promise.resolve()
    if (!jobId) return start()
    stop()
    controller = new AbortController()
    error.value = null
    state.value = 'queued'
    return poll(generation)
  }

  onScopeDispose(() => {
    stop()
    clearDownload()
  })

  return { state, progress, error, download, request, busy, start, retry, reset }
}
