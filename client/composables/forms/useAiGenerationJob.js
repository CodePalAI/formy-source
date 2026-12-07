import { formsApi } from '~/api/forms'
import { useAiQuota } from '~/composables/forms/useAiQuota'
import { isTransientPollError } from '~/lib/forms/ai-poll.js'
import { httpStatusOf } from '~/lib/sentry/httpStatus.js'

// Generation runs server-side under a 900 second job timeout: the blueprint,
// read in parallel parts when the document is long, then the conditional
// logic. Give up at the same point rather than earlier: a shorter budget
// reports a timeout for work that is still running and would have succeeded.
//
// The ceiling rose from 300s with long documents. A form of forty scanned
// pages is several large calls, and a poller that stopped at five minutes
// told the owner it had failed while the worker was still finishing it.
export const AI_GENERATION_MAX_ATTEMPTS = 225
export const AI_GENERATION_POLL_INTERVAL_MS = 4000

// A read the server answered with a refusal (the record is missing, the
// session ended, Laravel threw) means something is actually wrong, and three
// in a row end the run. A read that never got an answer does not count at all:
// a dropped connection, a 502 from a redeploy, a phone switched to another app.
// The job is unaffected by those, so polling carries on to the deadline. See
// `isTransientPollError`.
export const AI_GENERATION_MAX_CONSECUTIVE_POLL_ERRORS = 3

// A run picked back up after a reload keeps what is left of its deadline, but
// never less than a minute - one read at once, then fifteen more: the clock it
// is measured against is the browser's, and a job that is about to finish
// should not be abandoned over a few seconds of drift.
export const AI_GENERATION_MIN_RESUME_ATTEMPTS = 16

// What a resumed read can be told that a fresh one cannot. The record is for a
// run that someone else in this browser owns, or one that no longer exists.
const UNREADABLE_STATUSES = new Set([403, 404])

export function useAiGenerationJob() {
  const status = ref('idle')
  const wasAccepted = ref(false)
  const elapsedSeconds = ref(0)
  const error = ref(null)
  // The workspace the last run was started in, so a refresh after a failure
  // reads the same pool the run spent from.
  let runWorkspaceId = null
  // Resolved here, in setup, because `useState` behind it needs a Nuxt context
  // that a later event handler does not have.
  const { apply: applyQuota, refresh: refreshQuota } = useAiQuota({ workspaceId: () => runWorkspaceId })

  let pollTimeoutId = null
  let elapsedIntervalId = null
  let pendingReject = null
  let activeJobVersion = 0

  /**
   * Set while the component that owns this job is going away.
   *
   * `cancel()` rejects the run in flight, which is right when a person presses
   * stop — the caller is there to see it. On unmount there is nobody left to
   * observe it, so the rejection reached the runtime unhandled. Same reasoning
   * as `useAiFormChat`, and the same shape.
   */
  let tearingDown = false
  // The run that was current when the owner went away, as opposed to one the
  // person stopped themselves before that. Only the first is still wanted.
  let abandonedJobVersion = null

  const isRunning = computed(() => ['submitting', 'generating'].includes(status.value))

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

  function startElapsedTimer(initialSeconds = 0) {
    elapsedSeconds.value = initialSeconds
    elapsedIntervalId = setInterval(() => {
      elapsedSeconds.value += 1
    }, 1000)
  }

  function cancel() {
    activeJobVersion += 1
    clearTimers()
    if (pendingReject) {
      pendingReject(new Error('generation_cancelled'))
      pendingReject = null
    }
    status.value = 'idle'
    error.value = null
  }

  /**
   * @param {object} [options]
   * @param {number} [options.maxAttempts] reads before the run is reported as timed out.
   * @param {boolean} [options.immediate] read at once rather than one interval from now.
   * @param {boolean} [options.resuming] the run was started on an earlier page load.
   */
  function pollGeneration(generationId, jobVersion, {
    maxAttempts = AI_GENERATION_MAX_ATTEMPTS,
    immediate = false,
    resuming = false,
  } = {}) {
    return new Promise((resolve, reject) => {
      let attempts = 0
      let consecutiveErrors = 0
      pendingReject = reject

      function poll() {
        if (jobVersion !== activeJobVersion) {
          reject(new Error('generation_cancelled'))
          return
        }
        if (attempts >= maxAttempts) {
          reject(new Error('generation_timeout'))
          return
        }

        const delay = immediate && attempts === 0 ? 0 : AI_GENERATION_POLL_INTERVAL_MS
        attempts += 1
        pollTimeoutId = setTimeout(() => {
          pollTimeoutId = null
          formsApi.ai.get(generationId)
            .then((data) => {
              if (jobVersion !== activeJobVersion) {
                reject(new Error('generation_cancelled'))
                return
              }

              consecutiveErrors = 0

              const completion = data?.ai_form_completion
              // Saved as a form already, by this tab before the reload or by
              // another. Opening it again would make a second copy of the same
              // form, so a resumed run stands down instead.
              if (resuming && completion?.form_id) {
                reject(new Error('generation_already_saved'))
                return
              }
              if (completion?.status === 'completed') {
                try {
                  resolve(JSON.parse(completion.result))
                } catch {
                  reject(new Error('generation_invalid_result'))
                }
                return
              }
              if (completion?.status === 'failed') {
                // What failed and whether the files survived it travel with
                // the rejection, so the screen can say something useful and
                // keep the author's attachments when it can.
                const failure = new Error('generation_failed')
                failure.data = {
                  message: completion.error || null,
                  code: completion.error_code || 'generation_failed',
                  attachmentsKept: completion.context?.attachments_returned === true,
                }
                reject(failure)
                return
              }
              poll()
            })
            .catch((pollError) => {
              if (jobVersion !== activeJobVersion) {
                reject(new Error('generation_cancelled'))
                return
              }

              if (isTransientPollError(pollError)) {
                poll()
                return
              }

              if (resuming && UNREADABLE_STATUSES.has(httpStatusOf(pollError))) {
                reject(new Error('generation_unavailable'))
                return
              }

              consecutiveErrors += 1
              if (consecutiveErrors >= AI_GENERATION_MAX_CONSECUTIVE_POLL_ERRORS) {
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

  /**
   * @param {object} options
   * @param {number|string|null} [options.workspaceId] the workspace the form
   *   will be made in, which decides whose AI allowance pays for it.
   * @param {'author'|'detected'|'default'} [options.presentationStyleSource]
   *   who chose the style: the author on the switch, the switch reading the
   *   description, or nobody. The server may still build a description that
   *   asks for one question at a time as focused unless the author chose.
   * @param {(accepted: { completionId: string|number, presentationStyle: string }) => void} [options.onAccepted]
   *   told the moment the server takes the job, with the style it settled on,
   *   so the caller can keep both somewhere that outlives this page.
   */
  function start({
    prompt,
    presentationStyle = 'classic',
    presentationStyleSource = null,
    sourceCompletionId = null,
    attachmentIds = [],
    workspaceId = null,
    onAccepted = null,
    onAcceptedAfterCancel = null,
  } = {}) {
    const normalizedPrompt = String(prompt || '').trim()
    const files = Array.isArray(attachmentIds) ? attachmentIds.filter(Boolean) : []
    // A photographed form is a request. Someone who attaches one and presses
    // generate has said what they want, and demanding a sentence as well reads
    // as the upload not having counted.
    if (!normalizedPrompt && !files.length) {
      return Promise.reject(new Error('generation_prompt_required'))
    }
    if (isRunning.value) {
      return Promise.reject(new Error('generation_busy'))
    }

    cancel()
    runWorkspaceId = workspaceId || null
    const jobVersion = activeJobVersion
    let completionId = null
    wasAccepted.value = false
    status.value = 'submitting'
    startElapsedTimer()

    const reportAccepted = (id, acceptedStyle) => {
      if (typeof onAccepted !== 'function') return
      // The caller's bookkeeping must not be able to fail the run itself.
      try {
        onAccepted({
          completionId: id,
          presentationStyle: ['classic', 'focused'].includes(acceptedStyle) ? acceptedStyle : presentationStyle,
        })
      } catch {
        // ignored on purpose
      }
    }

    const run = formsApi.ai.generate({
      form_prompt: normalizedPrompt,
      generation_params: {
        presentation_style: presentationStyle,
        ...(presentationStyleSource ? { presentation_style_source: presentationStyleSource } : {}),
      },
      // Names the document read this form is being built from, when there was
      // one. The server bills the pair as a single import; omitted entirely
      // rather than sent as null so a typed prompt looks like what it is.
      ...(sourceCompletionId ? { source_completion_id: sourceCompletionId } : {}),
      // The files the author staged while they were writing. Read in the same
      // call that builds the form, so an attached scan costs one generation
      // rather than the two an interpret-then-build round trip took.
      ...(files.length ? { attachment_ids: files } : {}),
      // The workspace the form will be made in. Inside an organisation's
      // workspace the request is counted against the organisation's pool.
      ...(workspaceId ? { workspace_id: workspaceId } : {}),
    })
      .then((response) => {
        if (jobVersion !== activeJobVersion) {
          // Taken after its screen went away - generate pressed, then a link
          // followed before the answer came back. The server runs and charges
          // it all the same, so the id still goes to whoever can pick it up.
          if (jobVersion === abandonedJobVersion && response?.ai_form_completion_id) {
            reportAccepted(response.ai_form_completion_id, response.presentation_style)
          } else if (response?.ai_form_completion_id) {
            // Stopped by the person before the answer arrived. The server took
            // it anyway: the allowance is spent and so are the staged files,
            // which the caller must stop offering for the next run.
            applyQuota(response.ai_usage)
            if (typeof onAcceptedAfterCancel === 'function') {
              try {
                onAcceptedAfterCancel({ completionId: response.ai_form_completion_id, attachmentIds: files })
              } catch {
                // ignored on purpose
              }
            }
          }
          throw new Error('generation_cancelled')
        }
        if (!response?.ai_form_completion_id) {
          throw new Error('generation_missing_id')
        }
        completionId = response.ai_form_completion_id
        // The moment the server took the job. From here the worker owns the
        // staged attachments and deletes them when it finishes, whether it
        // succeeded or not - so a caller holding their ids has to know that
        // they are now spent, however this ends.
        wasAccepted.value = true
        // Recorded the moment the server accepts the job, because that is when
        // the allowance was charged — cancelling afterwards does not give it
        // back, so the counter must not pretend otherwise.
        applyQuota(response.ai_usage)
        status.value = 'generating'
        reportAccepted(completionId, response.presentation_style)
        return pollGeneration(response.ai_form_completion_id, jobVersion)
      })

    return settle(run, jobVersion, () => completionId)
  }

  /**
   * Pick a run back up after the page that started it went away.
   *
   * The job carried on server-side through the reload, and the allowance was
   * charged when it was accepted, so nothing here asks for it again or touches
   * the quota. Reading starts at once - the result is often already there -
   * and stops at what is left of the original deadline.
   *
   * Rejects with `generation_unavailable` when the run is not this person's or
   * no longer exists, and `generation_already_saved` when it was turned into a
   * form already. Neither is a failure to show anyone.
   *
   * @param {{ completionId: string|number, acceptedAt?: number }} run
   */
  function resume({ completionId, acceptedAt = null } = {}) {
    if (!completionId) {
      return Promise.reject(new Error('generation_missing_id'))
    }
    if (isRunning.value) {
      return Promise.reject(new Error('generation_busy'))
    }

    cancel()
    const jobVersion = activeJobVersion
    const elapsedMs = Number.isFinite(acceptedAt) ? Math.max(0, Date.now() - acceptedAt) : 0
    const maxAttempts = Math.max(
      AI_GENERATION_MIN_RESUME_ATTEMPTS,
      AI_GENERATION_MAX_ATTEMPTS - Math.floor(elapsedMs / AI_GENERATION_POLL_INTERVAL_MS),
    )

    // Accepted already: the files staged for it were spent on the earlier load.
    wasAccepted.value = true
    status.value = 'generating'
    startElapsedTimer(Math.floor(elapsedMs / 1000))

    const run = pollGeneration(completionId, jobVersion, {
      maxAttempts,
      immediate: true,
      resuming: true,
    })

    return settle(run, jobVersion, () => completionId)
  }

  function settle(run, jobVersion, completionIdOf) {
    return run
      .then((result) => {
        if (jobVersion !== activeJobVersion) throw new Error('generation_cancelled')
        status.value = 'completed'
        return { structure: result, completionId: completionIdOf() }
      })
      // Every shared write below is gated on this still being the current job.
      //
      // `cancel()` cannot settle a chain that has not reached `pollGeneration()`
      // yet — `pendingReject` is null until then — so a cancelled chain's
      // handlers run late, by which time the user may have started another.
      // Ungated, the stale chain reported itself idle over the running job and
      // then cleared that job's poll timer and `pendingReject` in `finally`,
      // wedging it forever: its promise never settled, the overlay vanished,
      // and the generation the user had been charged for became unreadable.
      // `useAiFormChat` already gates for exactly this reason.
      .catch((jobError) => {
        // Before the stale-version gate below, which re-throws: `cancel()`
        // bumps the version itself, so on teardown every rejection it creates
        // would leave here through that branch and reach nobody.
        if (tearingDown && jobError?.message === 'generation_cancelled') {
          return null
        }

        if (jobVersion !== activeJobVersion) throw jobError

        if (jobError?.message === 'generation_cancelled') {
          status.value = 'idle'
        } else {
          status.value = 'error'
          error.value = jobError
          // A failed generation is refunded server-side, so the figure taken
          // at acceptance is stale. Re-read it; a cancellation is not
          // refunded and must keep the charge it already showed.
          refreshQuota()
        }

        // The one rejection nobody can be left to catch: this composable made
        // it, on its own way out. Everything else still reaches the caller.
        if (tearingDown && jobError?.message === 'generation_cancelled') {
          return null
        }

        throw jobError
      })
      .finally(() => {
        if (jobVersion !== activeJobVersion) return
        pendingReject = null
        clearTimers()
      })
  }

  onBeforeUnmount(() => {
    tearingDown = true
    if (isRunning.value) abandonedJobVersion = activeJobVersion
    cancel()
  })

  return {
    status: readonly(status),
    elapsedSeconds: readonly(elapsedSeconds),
    error: readonly(error),
    /**
     * Whether the server accepted this generation.
     *
     * The difference between a request that was refused - a plan limit, a
     * prompt too long - and one that ran and failed. Only the second spends
     * the staged files, and only the second should cost the author the
     * attachments they would otherwise still be holding.
     */
    wasAccepted: readonly(wasAccepted),
    isRunning,
    start,
    resume,
    cancel,
  }
}