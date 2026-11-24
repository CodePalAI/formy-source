import { formsApi } from '~/api/forms'
import { useAiQuota } from '~/composables/forms/useAiQuota'
import { isTransientPollError } from '~/lib/forms/ai-poll.js'
import { normalizeChatAnswer, normalizeChatDocumentImport, normalizeChatExecution, normalizeChatLimitations, normalizeChatOutcomes, normalizeChatPrefillLinks, normalizeChatPrefillNotices, normalizeChatBatchFill } from '~/lib/forms/ai-chat-result'

/**
 * One turn of the editor's "chat with your form" conversation.
 *
 * Deliberately separate from `useAiGenerationJob`, which owns whole-form
 * generation: that job is a one-shot behind a full-screen overlay, while a
 * chat turn is usually short, repeated, and runs inside a modal the user stays
 * in. The shapes of "what am I waiting for" and "what
 * happens when it fails" are different enough that sharing one composable
 * meant branching on a flag in every method.
 */

// The budget deliberately outlasts the job's own 900 second timeout
// (`GenerateAiFormChat::$timeout`): a job killed at that ceiling records a real
// failure message, and giving up first would replace it with a generic "taking
// too long" that says nothing. Worse, the turn goes on and is charged, and its
// result lands where nobody is polling for it. A turn that imports a long
// attached form legitimately runs for minutes; at 140 seconds, which is what
// this used to allow, the chat gave up on exactly those.
export const AI_CHAT_MAX_ATTEMPTS = 480
export const AI_CHAT_POLL_INTERVAL_MS = 2000

// Three refusals in a row from the server (the record is missing, the session
// ended, Laravel threw) mean something is actually wrong. A read that never got
// an answer, such as a dropped connection, a 502 mid-deploy or a phone switched
// to another app, does not count. The turn is unaffected and already charged,
// so polling carries on to the deadline. See `isTransientPollError`.
export const AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS = 3

export function useAiFormChat() {
  const status = ref('idle')
  const elapsedSeconds = ref(0)
  /**
   * Whether the server took the last turn, as opposed to refusing it.
   *
   * The difference decides what happens to the files that travelled with it:
   * an accepted turn owns them - the worker deletes the staged copies when it
   * finishes, success or not - while a refused one never touched them, so they
   * are still there to send again.
   */
  const wasAccepted = ref(false)
  // Resolved here, in setup, because `useState` behind it needs a Nuxt context
  // that a later event handler does not have.
  const { apply: applyQuota, refresh: refreshQuota } = useAiQuota()

  let pollTimeoutId = null
  let elapsedIntervalId = null
  let pendingReject = null
  let activeTurn = 0

  /**
   * Set while the component that owns this chat is going away.
   *
   * `cancel()` rejects the turn in flight, which is right when a person presses
   * stop — the caller is there to see it. On unmount there is nobody left to
   * observe it, so the rejection reached the runtime unhandled and turned a
   * fully passing test run into a failing one.
   */
  let tearingDown = false

  const isRunning = computed(() => ['submitting', 'thinking'].includes(status.value))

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

  function startElapsedTimer() {
    elapsedSeconds.value = 0
    elapsedIntervalId = setInterval(() => {
      elapsedSeconds.value += 1
    }, 1000)
  }

  function cancel() {
    activeTurn += 1
    clearTimers()
    if (pendingReject) {
      pendingReject(new Error('chat_cancelled'))
      pendingReject = null
    }
    status.value = 'idle'
  }

  function pollTurn(completionId, turn) {
    return new Promise((resolve, reject) => {
      let attempts = 0
      let consecutiveErrors = 0
      pendingReject = reject

      function poll() {
        if (turn !== activeTurn) {
          reject(new Error('chat_cancelled'))
          return
        }
        if (attempts >= AI_CHAT_MAX_ATTEMPTS) {
          reject(new Error('chat_timeout'))
          return
        }

        attempts += 1
        pollTimeoutId = setTimeout(() => {
          pollTimeoutId = null
          formsApi.ai.get(completionId)
            .then((data) => {
              if (turn !== activeTurn) {
                reject(new Error('chat_cancelled'))
                return
              }

              consecutiveErrors = 0

              const completion = data?.ai_form_completion
              if (completion?.status === 'completed') {
                resolve(parseResult(completion.result))
                return
              }
              if (completion?.status === 'failed') {
                // The server's own sentence for what failed (the provider
                // being unavailable or busy, or this turn) beats a generic one,
                // and a failed turn hands its files back for the next try.
                const failure = new Error('chat_failed')
                failure.data = {
                  message: completion.error || null,
                  code: completion.error_code || null,
                  attachmentsKept: completion.context?.attachments_returned === true,
                }
                reject(failure)
                return
              }
              poll()
            })
            .catch((pollError) => {
              if (turn !== activeTurn) {
                reject(new Error('chat_cancelled'))
                return
              }
              if (pollError?.message === 'chat_invalid_result') {
                reject(pollError)
                return
              }
              if (isTransientPollError(pollError)) {
                poll()
                return
              }

              consecutiveErrors += 1
              if (consecutiveErrors >= AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS) {
                // A failed status read is not a failed job or a refund.
                reject(new Error('chat_poll_error', { cause: pollError }))
                return
              }

              poll()
            })
        }, AI_CHAT_POLL_INTERVAL_MS)
      }

      poll()
    })
  }

  /**
   * The API stores the result as JSON, and has returned it both already-parsed
   * and as a string across drivers. Accepting either keeps the modal from
   * having to care which.
   */
  function parseResult(result) {
    let parsed = result
    if (typeof result === 'string') {
      try {
        parsed = JSON.parse(result)
      } catch {
        throw new Error('chat_invalid_result')
      }
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || typeof parsed.summary !== 'string'
      || (parsed.properties !== null && !Array.isArray(parsed.properties))) {
      throw new Error('chat_invalid_result')
    }
    const hasExecution = Object.hasOwn(parsed, 'execution')
    const execution = hasExecution ? normalizeChatExecution(parsed.execution) : null
    if (hasExecution && !execution) {
      throw new Error('chat_invalid_result')
    }

    return {
      summary: typeof parsed?.summary === 'string' ? parsed.summary : '',
      answer: normalizeChatAnswer(parsed.answer),
      form_title: typeof parsed.form_title === 'string' ? parsed.form_title : null,
      outcomes: normalizeChatOutcomes(parsed.outcomes),
      execution,
      limitations: normalizeChatLimitations(parsed.limitations),
      // `null` when the turn answered a question rather than changing anything,
      // which is what stops the editor registering an undo step for nothing.
      properties: Array.isArray(parsed?.properties) ? parsed.properties : null,
      // Form-level settings the turn changed, as a patch rather than a form:
      // empty when it changed none. Applied by the client like the blocks are,
      // and inside the same undo step.
      settings: parsed?.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)
        && Object.keys(parsed.settings).length
        ? parsed.settings
        : null,
      // The emails the form sends, which the server already wrote. A receipt
      // rather than a patch: there is nothing here for the client to apply, and
      // nothing the undo step can take back — the list only tells the editor
      // that the notifications it holds in cache are now out of date.
      notifications: Array.isArray(parsed?.notifications) ? parsed.notifications : [],
      changes: Array.isArray(parsed?.changes) ? parsed.changes : [],
      // Form-level actions the turn asked permission for. Never applied by the
      // server — the client is the only side that knows what they would cost.
      proposals: Array.isArray(parsed?.proposals) ? parsed.proposals : [],
      // Suggestions for the next message, not questions the turn is waiting on.
      // Clicking one fills the composer rather than sending it, so the charge
      // stays somewhere the author can see it coming.
      followUps: Array.isArray(parsed?.follow_ups) ? parsed.follow_ups : [],
      // Set when the turn copied a whole attached form. The one kind of turn
      // allowed to land above the plan's field cap, because cutting the owner's
      // own form down to it is what "only the first page came back" was.
      documentImport: normalizeChatDocumentImport(parsed.document_import),
      // Personal links the turn prepared from the saved form, and what the
      // owner should know before sending one. Deliverables, not edits: nothing
      // here is applied to the form, and nothing has been sent to anyone.
      prefillLinks: normalizeChatPrefillLinks(parsed.prefill_links),
      prefillNotices: normalizeChatPrefillNotices(parsed.prefill_notices),
      openPage: parsed.open_page === 'summary' ? 'summary' : null,
      // Rows for the form's batch fill list, read out of a list the owner
      // gave. A proposal: nothing is saved until they add it from the card.
      batchFill: normalizeChatBatchFill(parsed.batch_fill),
    }
  }

  /**
   * @param {object}   payload
   * @param {string}   payload.prompt            the author's message
   * @param {object}   payload.formStructure     `{ title, properties }` as the editor holds it
   * @param {string[]} payload.focusFieldIds     ids of the blocks tagged in the message
   * @param {object[]} payload.history           prior turns `{ role, content }`
   * @param {number|null} payload.formId          persisted form being edited
   * @param {number|null} payload.workspaceId     workspace owning a draft
   * @param {string}   payload.presentationStyle
   * @param {string[]} payload.attachmentIds  staged files travelling with this turn
   */
  function send({ prompt, formStructure, focusFieldIds = [], history = [], formId = null, workspaceId = null, presentationStyle = 'classic', sourceCompletionId = null, attachmentIds = [] } = {}) {
    const message = String(prompt || '').trim()
    // Files alone are a request: dropping three scans on the conversation says
    // "these" as clearly as any sentence would, and demanding one be typed
    // anyway is asking the author to narrate what they just handed over.
    if (!message && !attachmentIds.length) return Promise.reject(new Error('chat_prompt_required'))
    if (isRunning.value) return Promise.reject(new Error('chat_busy'))

    cancel()
    const turn = activeTurn
    let completionId = null
    wasAccepted.value = false
    status.value = 'submitting'
    startElapsedTimer()

    const request = {
      chat_prompt: message || null,
      current_form_structure: formStructure,
      focus_field_ids: focusFieldIds,
      history,
      generation_params: { presentation_style: presentationStyle },
    }
    if (formId) request.form_id = formId
    else if (workspaceId) request.workspace_id = workspaceId
    // Names the scan this turn acts on, when the author just uploaded one. The
    // read was already charged and the turn rides on it, so an import costs one
    // action rather than two.
    if (sourceCompletionId) request.source_completion_id = sourceCompletionId
    // The files themselves, read inside the same call that edits the form
    // rather than in a separate one whose only output was a paragraph
    // describing them.
    if (attachmentIds.length) request.attachment_ids = attachmentIds

    return formsApi.ai.chat(request)
      .then((response) => {
        if (turn !== activeTurn) throw new Error('chat_cancelled')
        if (!response?.ai_form_completion_id) throw new Error('chat_missing_id')
        completionId = response.ai_form_completion_id
        wasAccepted.value = true

        // Recorded the moment the server accepts the turn, because that is when
        // the allowance was charged. Doing it after the poll would leave the
        // counter a message too high whenever someone stops a turn mid-flight —
        // the charge stands either way.
        applyQuota(response.ai_usage)

        status.value = 'thinking'
        return pollTurn(response.ai_form_completion_id, turn)
      })
      .then((result) => {
        if (turn !== activeTurn) throw new Error('chat_cancelled')
        status.value = 'idle'
        return { ...result, completionId }
      })
      .catch((turnError) => {
        // `cancel()` cannot settle a chain that has not reached `pollTurn()`
        // yet — there is no `pendingReject` to call until the POST returns —
        // so a stopped turn's handlers run late, by which time the user may
        // already have sent another. Every shared-state write below is
        // therefore gated on this still being the current turn; without the
        // gate a stale chain reported itself idle over a running turn and
        // cleared that turn's poll timer, wedging it forever.
        if (turn === activeTurn) {
          status.value = 'idle'
          // A failed turn may have been refunded, while a failed status read
          // tells us nothing about its charge. Re-read rather than adjust
          // locally: only the server knows whether a refund landed.
          // The `turn === activeTurn` gate is also what keeps a
          // cancelled turn out of here — `cancel()` bumps the turn, and a
          // cancelled turn keeps its charge and must not re-read a count a
          // newer turn has already moved.
          refreshQuota()
        }

        // The one rejection nobody can be left to catch: this composable made
        // it, on its own way out. Everything else still reaches the caller.
        if (tearingDown && turnError?.message === 'chat_cancelled') {
          return null
        }

        throw turnError
      })
      .finally(() => {
        if (turn !== activeTurn) return
        pendingReject = null
        clearTimers()
      })
  }

  onBeforeUnmount(() => {
    tearingDown = true
    cancel()
  })

  return {
    status: readonly(status),
    elapsedSeconds: readonly(elapsedSeconds),
    wasAccepted: readonly(wasAccepted),
    isRunning,
    send,
    cancel,
  }
}
