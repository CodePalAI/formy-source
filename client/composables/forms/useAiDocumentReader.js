import { formsApi } from '~/api/forms'
import { useAiQuota } from '~/composables/forms/useAiQuota'
import { isTransientPollError } from '~/lib/forms/ai-poll.js'

/**
 * Reads an uploaded paper form into a field list the author can review.
 *
 * Budget is pinned to `ReadAiFormDocument::$timeout` (600s) by
 * `test/unit/ai-document-budget.test.ts`. Giving up before the worker does
 * would tell the author the read failed while a vision call they have already
 * been charged for is still running and about to succeed. A long document is
 * read in parts, with a second try at any part that fails, which is what the
 * worker's ceiling is sized for.
 */
export const AI_DOCUMENT_BUDGET_MS = 600_000

/**
 * How long to wait before each check, until the schedule runs out and the
 * steady interval takes over.
 *
 * It used to be a flat five seconds from the first check, which meant a
 * single-page scan already read in three still sat there until five — and the
 * first thing an author ever saw of this feature was a wait with nothing in
 * it. The early checks are cheap, one small GET against a row we have already
 * written, and they are the ones that decide whether this feels immediate. So
 * they come fast and then back off.
 */
export const AI_DOCUMENT_POLL_SCHEDULE_MS = [1_000, 1_500, 2_000, 2_500, 3_000, 4_000]

export const AI_DOCUMENT_POLL_INTERVAL_MS = 5_000

// Same reasoning as generation: three refusals in a row from the server end
// the read, while a request that never got an answer does not count and
// polling carries on to the deadline. See `isTransientPollError`.
export const AI_DOCUMENT_MAX_CONSECUTIVE_POLL_ERRORS = 3

// Mirrors `AiReadDocumentRequest::MAX_KILOBYTES`. Checked here as well so a
// 40MB photo is refused before it is uploaded over a phone connection, rather
// than after.
export const AI_DOCUMENT_MAX_BYTES = 15360 * 1024

/**
 * How long an ordinary read takes, near enough.
 *
 * Not a promise and never used as a deadline — only to shape the progress bar,
 * so it advances at the rate real reads advance instead of crawling against a
 * ten-minute ceiling almost no document reaches.
 */
export const AI_DOCUMENT_TYPICAL_READ_MS = 32_000

/**
 * The bar stops here and waits.
 *
 * A progress bar that reaches the end while the work continues is a lie the
 * author catches, and what they do next is reload the page — the exact failure
 * this exists to prevent. It approaches this ceiling and completes only when
 * the result does.
 */
const PROGRESS_CEILING = 0.92

export const AI_DOCUMENT_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
  'text/tab-separated-values',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/plain',
  'text/markdown',
  'text/html',
  '.jpeg',
  '.jpg',
  '.png',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
  '.pdf',
  '.doc',
  '.docx',
  '.xlsx',
  '.ods',
  '.csv',
  '.tsv',
  '.pptx',
  '.odp',
  '.odt',
  '.rtf',
  '.txt',
  '.md',
  '.markdown',
  '.html',
  '.htm',
].join(',')

const AI_DOCUMENT_TRUSTED_EXTENSIONS = /\.(jpe?g|png|webp|gif|heic|heif|pdf|docx?|xlsx|ods|csv|tsv|pptx|odp|odt|rtf|txt|md|markdown|html?)$/i

/**
 * Refuse a file the server is going to refuse anyway.
 *
 * Uploading 40MB over a phone connection only to be told the limit is 15MB is
 * the worst version of this feature, and the check costs nothing here.
 *
 * Reached from outside as the composable's `validate`, and exported by name for
 * the archive importer — which screens a whole drop of files before uploading
 * any of them, and so cannot go through the single-document composable.
 *
 * @returns {string|null} an error key, or null when the file is acceptable.
 */
export function validateAiDocument(file, maxBytes = AI_DOCUMENT_MAX_BYTES) {
  if (!file) return 'document_missing'
  if (file.size > maxBytes) return 'document_too_large'

  const accepted = AI_DOCUMENT_ACCEPT.split(',')
  // Office and text formats are not reliably typed by the browser: modern
  // Office files are ZIPs, CSV may arrive as Excel or plain text, and Markdown
  // is often empty. The name is trusted here only as a cheap pre-flight; the
  // server then proves the structure or decodes the text before using it.
  if (AI_DOCUMENT_TRUSTED_EXTENSIONS.test(file.name || '')) return null
  // Some browsers report an empty type for HEIC from the camera roll, so an
  // unknown type falls through to the server's extension check rather than
  // being rejected here on a guess.
  if (file.type && !accepted.includes(file.type)) return 'document_unsupported'

  return null
}

/**
 * How long the next check waits, given how many have already been made.
 *
 * Exported for the budget test, which adds the schedule up and holds the total
 * against the worker's own timeout.
 */
export function pollDelayAt(attempt) {
  return AI_DOCUMENT_POLL_SCHEDULE_MS[attempt] ?? AI_DOCUMENT_POLL_INTERVAL_MS
}

/** How many checks fit inside the budget. */
export function pollAttemptsWithin(budgetMs = AI_DOCUMENT_BUDGET_MS) {
  let elapsed = 0
  let attempts = 0

  while (elapsed + pollDelayAt(attempts) <= budgetMs) {
    elapsed += pollDelayAt(attempts)
    attempts += 1
  }

  return attempts
}

export function useAiDocumentReader() {
  const status = ref('idle')
  const elapsedMs = ref(0)
  const error = ref(null)
  /**
   * The document being read, as the author knows it.
   *
   * A spinner cannot say which file it is working on, and once there is one to
   * name — a 4MB PDF that will take half a minute — not naming it is what makes
   * the wait read as a hang rather than as work.
   */
  const file = ref(null)
  const { apply: applyQuota, refresh: refreshQuota, limits } = useAiQuota()
  const validate = candidate => validateAiDocument(candidate, limits.value?.attachment_max_bytes ?? AI_DOCUMENT_MAX_BYTES)

  let pollTimeoutId = null
  let elapsedIntervalId = null
  let pendingReject = null
  let activeJobVersion = 0

  const isRunning = computed(() => ['uploading', 'reading'].includes(status.value))
  const elapsedSeconds = computed(() => Math.floor(elapsedMs.value / 1000))

  /**
   * How far along the read looks, between 0 and 1.
   *
   * Derived from elapsed time rather than measured, because there is nothing to
   * measure: the worker reports "processing" until the instant it reports a
   * result. It rises quickly and then slows, which is both what the underlying
   * work does — most documents finish early, the long tail is multi-page PDFs —
   * and what keeps the bar from visibly stalling at any one point.
   */
  const progress = computed(() => {
    if (status.value === 'completed') return 1
    if (!isRunning.value) return 0

    return PROGRESS_CEILING * (1 - Math.exp(-elapsedMs.value / AI_DOCUMENT_TYPICAL_READ_MS))
  })

  /** Past this, the wait has earned a word about why rather than only a bar. */
  const isSlow = computed(() => isRunning.value && elapsedMs.value >= 20_000)

  function clearTimers() {
    if (pollTimeoutId) {
      clearTimeout(pollTimeoutId)
      pollTimeoutId = null
    }
    if (elapsedIntervalId) {
      clearInterval(elapsedIntervalId)
      elapsedIntervalId = null
    }
  }

  function cancel() {
    activeJobVersion += 1
    clearTimers()
    if (pendingReject) {
      pendingReject(new Error('document_cancelled'))
      pendingReject = null
    }
    status.value = 'idle'
    error.value = null
    file.value = null
  }

  /** Put the reader back to rest without disturbing a read already running. */
  function reset() {
    if (isRunning.value) return
    status.value = 'idle'
    error.value = null
    file.value = null
    elapsedMs.value = 0
  }

  function pollRead(completionId, jobVersion) {
    return new Promise((resolve, reject) => {
      const maxAttempts = pollAttemptsWithin()
      let attempts = 0
      let consecutiveErrors = 0
      pendingReject = reject

      function poll() {
        if (jobVersion !== activeJobVersion) {
          reject(new Error('document_cancelled'))
          return
        }
        if (attempts >= maxAttempts) {
          reject(new Error('document_timeout'))
          return
        }

        const delay = pollDelayAt(attempts)
        attempts += 1
        pollTimeoutId = setTimeout(() => {
          pollTimeoutId = null
          formsApi.ai.get(completionId)
            .then((data) => {
              if (jobVersion !== activeJobVersion) {
                reject(new Error('document_cancelled'))
                return
              }

              consecutiveErrors = 0

              const completion = data?.ai_form_completion
              if (completion?.status === 'completed') {
                try {
                  resolve(JSON.parse(completion.result))
                } catch {
                  reject(new Error('document_invalid_result'))
                }
                return
              }
              if (completion?.status === 'failed') {
                const failure = new Error('document_failed')
                // The worker writes a human sentence for the common causes — an
                // unreadable photo, a password-locked PDF — and it is far more
                // use than "something went wrong".
                failure.serverMessage = completion?.error || null
                reject(failure)
                return
              }
              poll()
            })
            .catch((pollError) => {
              if (jobVersion !== activeJobVersion) {
                reject(new Error('document_cancelled'))
                return
              }

              if (isTransientPollError(pollError)) {
                poll()
                return
              }

              consecutiveErrors += 1
              if (consecutiveErrors >= AI_DOCUMENT_MAX_CONSECUTIVE_POLL_ERRORS) {
                reject(pollError)
                return
              }

              poll()
            })
        }, delay)
      }

      poll()
    })
  }

  /** Whether a dropped or pasted file is one this reader would take. */
  function accepts(candidate) {
    return validate(candidate) === null
  }

  function describe(candidate) {
    return {
      name: String(candidate?.name || ''),
      size: Number(candidate?.size || 0),
      type: String(candidate?.type || ''),
    }
  }

  function read(candidate) {
    if (isRunning.value) return Promise.reject(new Error('document_busy'))

    const invalid = validate(candidate)
    if (invalid) {
      // Named even when refused: "too large" is only actionable beside the name
      // and size of the file it refers to.
      file.value = candidate ? describe(candidate) : null
      return Promise.reject(new Error(invalid))
    }

    cancel()
    const jobVersion = activeJobVersion
    let completionId = null
    file.value = describe(candidate)
    status.value = 'uploading'
    error.value = null
    elapsedMs.value = 0
    elapsedIntervalId = setInterval(() => {
      elapsedMs.value += 250
    }, 250)

    return formsApi.ai.readDocument(candidate)
      .then((response) => {
        if (jobVersion !== activeJobVersion) throw new Error('document_cancelled')
        if (!response?.ai_form_completion_id) throw new Error('document_missing_id')

        applyQuota(response.ai_usage)
        completionId = response.ai_form_completion_id
        status.value = 'reading'
        return pollRead(response.ai_form_completion_id, jobVersion)
      })
      .then((result) => {
        if (jobVersion !== activeJobVersion) throw new Error('document_cancelled')
        status.value = 'completed'
        return {
          document: result?.document ?? null,
          prompt: String(result?.form_prompt || ''),
          // Carried out so the generation built from this read can name it and
          // ride on the charge already taken for it. An import is one thing the
          // author asked for and is billed as one.
          completionId,
          file: file.value,
        }
      })
      // Gated on job version for the same reason as `useAiGenerationJob`: a
      // stale chain that clears the live job's timers wedges it permanently.
      .catch((jobError) => {
        if (jobVersion !== activeJobVersion) throw jobError

        if (jobError?.message === 'document_cancelled') {
          status.value = 'idle'
          file.value = null
        } else {
          status.value = 'error'
          error.value = jobError
          // A failed read is refunded server-side, so the count taken at
          // acceptance is stale. A cancellation is not refunded and keeps it.
          refreshQuota()
        }
        throw jobError
      })
      .finally(() => {
        if (jobVersion !== activeJobVersion) return
        pendingReject = null
        clearTimers()
      })
  }

  onBeforeUnmount(cancel)

  return {
    status: readonly(status),
    elapsedSeconds,
    elapsedMs: readonly(elapsedMs),
    progress,
    isSlow,
    file: readonly(file),
    error: readonly(error),
    isRunning,
    read,
    cancel,
    reset,
    validate,
    accepts,
  }
}
