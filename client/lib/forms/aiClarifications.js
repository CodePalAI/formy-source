/**
 * Reading the author's answers to the generator's questions.
 *
 * Pure functions, deliberately separate from the composable that applies them:
 * what counts as "changed" and which instructions that implies are the rules
 * the whole feature's economics rest on, and they are worth being able to test
 * without a Vue runtime or a stubbed HTTP client.
 */

/**
 * The answers as the generator would have them: every recommended option
 * chosen, which is exactly what the form already reflects.
 *
 * The review screen opens fully answered rather than empty. An author who
 * changes nothing has agreed with the generator, and an author who reads
 * nothing is no worse off than before any of this existed — which is what makes
 * it safe to show the screen by default rather than making it opt-in.
 */
export function defaultClarificationAnswers(clarifications = []) {
  return clarifications.map(clarification => ({
    optionIndexes: (clarification.options || [])
      .map((option, index) => (option.recommended ? index : null))
      .filter(index => index !== null),
    freeText: '',
  }))
}

/**
 * Whether an answer still leaves the form as the generator built it.
 *
 * Derived from what applying it would actually do, rather than from the
 * selection alone. The two can disagree: unticking a pre-selected answer on a
 * multi-select is plainly a change to the author, but there is nothing to send
 * unless the generator said what unticking means. Reporting "changed" for a
 * request nothing can carry out is how the review screen promises an update and
 * then silently doesn't make one.
 */
export function isClarificationUnchanged(clarification, answer) {
  if (answer?.freeText?.trim()) return false
  // A picked photo is a change even though it carries no instruction: the
  // recommended answer only says the form should have a cover image, not which
  // one, so choosing the picture is the rest of that answer rather than a
  // departure from it. It only counts while the answer that keeps an image is
  // the one selected.
  if (answer?.mediaUrl && keepsCoverImage(clarification, answer)) return false
  // Same shape of exception, different reason: a form setting is applied here
  // rather than described to the editing model, which can only change blocks.
  // Without this, picking "add the check" would look like agreeing with the
  // generator and be dropped.
  if (Object.keys(settingsForAnswer(clarification, answer)).length > 0) return false

  return instructionsForAnswer(clarification, answer).length === 0
}

/** Whether the selected answer is one that keeps a cover image. */
function keepsCoverImage(clarification, answer) {
  if (clarification?.kind !== 'image') return false

  return (answer?.optionIndexes ?? [])
    .some(index => clarification.options?.[index]?.instruction === null)
}

/**
 * What applying one answer would ask the editor to do.
 *
 * Selecting an option contributes its `instruction`; unticking one that started
 * ticked contributes its `undo_instruction`, because a ticked answer describes
 * something the form already has.
 */
function instructionsForAnswer(clarification, answer) {
  const chosen = answer?.optionIndexes ?? []
  const options = clarification?.options ?? []
  const instructions = []

  options.forEach((option, index) => {
    if (chosen.includes(index)) {
      if (option.instruction) instructions.push(option.instruction)
      return
    }

    // Only a multi-select has answers that start ticked and can be unticked.
    if (clarification?.multi_select && option.recommended && option.undo_instruction) {
      instructions.push(option.undo_instruction)
    }
  })

  return instructions
}

/**
 * The form-level settings a chosen option carries, if any.
 *
 * Only the product's own questions have these — the model's schema has no key
 * for them. See `BotProtectionClarification` on the API side.
 */
function settingsForAnswer(clarification, answer) {
  const chosen = answer?.optionIndexes ?? []
  const options = clarification?.options ?? []
  const settings = {}

  chosen.forEach((index) => {
    const patch = options[index]?.form_settings
    if (patch && typeof patch === 'object') Object.assign(settings, patch)
  })

  return settings
}

/**
 * Everything the author's answers change about the form itself, as opposed to
 * about its blocks. Merged in question order, so a later question wins — which
 * today can never happen, since only one question carries settings at all.
 */
export function clarificationFormSettings(clarifications = [], answers = []) {
  const settings = {}

  clarifications.forEach((clarification, index) => {
    Object.assign(settings, settingsForAnswer(clarification, answers[index]))
  })

  return settings
}

/**
 * The Hebrew instructions for everything the author changed, in the order the
 * questions were asked.
 *
 * Free text is passed through as written, with its question for context: the
 * author has described what they want in their own words, and rephrasing it
 * would only lose information.
 */
export function clarificationInstructions(clarifications = [], answers = []) {
  const instructions = []

  clarifications.forEach((clarification, index) => {
    const answer = answers[index]
    if (!answer) return

    instructions.push(...instructionsForAnswer(clarification, answer))

    const freeText = answer.freeText?.trim()
    if (freeText) instructions.push(`${clarification.question} ${freeText}`)
  })

  return instructions
}

/**
 * The cover image the author picked, or undefined when they picked none.
 *
 * Applied directly to the form rather than described to a model: it is a URL,
 * and routing one through a language model would spend a request to copy a
 * string.
 */
export function clarificationCoverImage(clarifications = [], answers = []) {
  let cover

  clarifications.forEach((clarification, index) => {
    if (clarification?.kind !== 'image') return

    const answer = answers[index]
    const chosen = answer?.mediaUrl
    if (!chosen) return

    // Only when the answer that *keeps* an image is still selected. The card
    // carries a picked picture across a change of mind so it is not lost if the
    // author goes back, which means the URL can outlive the decision to use it:
    // without this check, choosing a photo and then "בלי תמונה" would tell the
    // model to remove the cover image and set one anyway — and the direct
    // attribute would win.
    const keepsImage = (answer.optionIndexes ?? [])
      .some(optionIndex => clarification.options?.[optionIndex]?.instruction === null)

    if (keepsImage) cover = chosen
  })

  return cover
}

/**
 * Fold the instructions into one edit.
 *
 * Numbered rather than run together: the editor prompt is asked to satisfy
 * every part of a request, and a list makes "every part" countable for it in a
 * way that a paragraph does not.
 */
export function composeClarificationPrompt(instructions = []) {
  if (instructions.length === 0) return ''
  if (instructions.length === 1) return instructions[0]

  return instructions.map((instruction, index) => `${index + 1}. ${instruction}`).join('\n')
}
