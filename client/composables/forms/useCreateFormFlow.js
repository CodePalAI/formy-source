export const CREATE_FLOW_PHASES = Object.freeze({
  RESOLVING: 'resolving',
  // Step one: how the form gets made. Selecting here changes nothing but the
  // selection — no form is initialized, no request is sent, nothing is spent —
  // so changing your mind costs a click rather than a confirmation dialog.
  CHOOSING: 'choosing',
  // Dedicated AI prompt workspace, entered directly from `?base=ai` so the
  // declared intent is never downgraded to the generic starting-point list.
  AI: 'ai',
  // Step two for the blank path: how people will fill the form in. Asked
  // before the editor opens rather than inside it, because it decides the
  // shape of what the editor is about to show.
  EXPERIENCE: 'experience',
  GENERATING: 'generating',
  // The decisions the generator made, put back to the author before the editor
  // opens. Only reached in interactive mode, and only when the generator had
  // something worth asking — a confident generation goes straight through.
  REVIEWING: 'reviewing',
  IMPORTING: 'importing',
  EDITOR: 'editor',
  ERROR: 'error',
})

/**
 * Which screen the attempt is on, and which attempt it is.
 *
 * The attempt counter exists because everything interesting this flow does is
 * slow and abandonable: a template fetch, a document read, a generation. Each
 * can finish after the person has moved on, and with no version to check
 * against, a result from a discarded branch will attach itself to the new one.
 * Callers capture `attempt` before starting work and hand it back when it
 * lands; `isCurrentAttempt` decides whether the answer still matters.
 */
export function useCreateFormFlow() {
  const phase = ref(CREATE_FLOW_PHASES.RESOLVING)
  const error = ref(null)
  const attempt = ref(0)

  function setPhase(nextPhase) {
    if (!Object.values(CREATE_FLOW_PHASES).includes(nextPhase)) return
    phase.value = nextPhase
    if (nextPhase !== CREATE_FLOW_PHASES.ERROR) error.value = null
  }

  /**
   * Abandon whatever the previous branch had in flight.
   *
   * Called when the person changes direction, not on every phase change:
   * moving from a generation to its review is the same attempt continuing, and
   * invalidating it there would discard the result being reviewed.
   */
  function startAttempt() {
    attempt.value += 1
    return attempt.value
  }

  const isCurrentAttempt = token => token === attempt.value

  function showChooser() {
    startAttempt()
    setPhase(CREATE_FLOW_PHASES.CHOOSING)
  }

  function showAiComposer() {
    startAttempt()
    setPhase(CREATE_FLOW_PHASES.AI)
  }

  function showExperience() {
    startAttempt()
    setPhase(CREATE_FLOW_PHASES.EXPERIENCE)
  }

  function showReview() {
    setPhase(CREATE_FLOW_PHASES.REVIEWING)
  }

  function showEditor() {
    setPhase(CREATE_FLOW_PHASES.EDITOR)
  }

  function showError(nextError) {
    startAttempt()
    error.value = nextError || new Error('create_flow_error')
    phase.value = CREATE_FLOW_PHASES.ERROR
  }

  return {
    phase: readonly(phase),
    error: readonly(error),
    attempt: readonly(attempt),
    setPhase,
    startAttempt,
    isCurrentAttempt,
    showChooser,
    showAiComposer,
    showExperience,
    showReview,
    showEditor,
    showError,
  }
}