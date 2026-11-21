import { useAiFormChat } from '~/composables/forms/useAiFormChat'
import {
  clarificationCoverImage,
  clarificationFormSettings,
  clarificationInstructions,
  composeClarificationPrompt,
  defaultClarificationAnswers,
  isClarificationUnchanged,
} from '~/lib/forms/aiClarifications'

/**
 * Turning the author's answers into changes to the form.
 *
 * Two properties matter more than anything else here, and both are about cost.
 *
 * The first is that accepting every recommendation is free. The recommended
 * option is the one the generator already built, so its instruction is null and
 * there is nothing to apply — which means the automatic mode never spends a
 * second request, and neither does an author who reads the decisions and agrees
 * with them. That is the common case, and it is why the review screen can be
 * shown by default without making generation more expensive.
 *
 * The second is that changing three answers costs one request, not three.
 * Instructions are collected and sent as a single edit, which is also why each
 * one is written to stand alone.
 *
 * The edit itself reuses the editor's conversational endpoint rather than
 * introducing another. Applying "remove the signature field and its consent
 * clause" to an existing form is precisely what that endpoint does, down to the
 * confirmation it raises when a change would destroy submitted answers.
 *
 * The rules for reading answers live in `~/lib/forms/aiClarifications` rather
 * than here: they are pure, they are what the whole feature's economics rest
 * on, and they are worth testing without a Vue runtime behind them.
 */
export function useAiClarifications() {
  const chat = useAiFormChat()

  /**
   * Apply everything the author changed, in one edit.
   *
   * Resolves with `{ properties, coverImage, formSettings, changed }` —
   * `properties` is null when nothing needed a model, which is the case
   * whenever every recommendation was accepted, and whenever the only changes
   * were a picture or a form setting.
   */
  function apply({ clarifications = [], answers = [], formStructure, presentationStyle = 'classic', formId = null } = {}) {
    const instructions = clarificationInstructions(clarifications, answers)
    const coverImage = clarificationCoverImage(clarifications, answers)
    // Applied straight to the form: these are booleans and strings on the form
    // itself, and the editing endpoint only knows how to change blocks.
    const formSettings = clarificationFormSettings(clarifications, answers)

    if (instructions.length === 0) {
      return Promise.resolve({ properties: null, coverImage, formSettings, changed: 0 })
    }

    return chat.send({
      prompt: composeClarificationPrompt(instructions),
      formStructure,
      presentationStyle,
      formId,
    }).then(result => ({
      properties: result?.properties ?? null,
      coverImage,
      formSettings,
      changed: instructions.length,
    }))
  }

  return {
    status: chat.status,
    isRunning: chat.isRunning,
    elapsedSeconds: chat.elapsedSeconds,
    defaultAnswers: defaultClarificationAnswers,
    isUnchanged: isClarificationUnchanged,
    instructionsFor: clarificationInstructions,
    coverImageFor: clarificationCoverImage,
    formSettingsFor: clarificationFormSettings,
    apply,
    cancel: chat.cancel,
  }
}
