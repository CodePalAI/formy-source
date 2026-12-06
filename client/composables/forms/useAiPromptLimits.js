/**
 * How much prompt text the AI surfaces accept, in characters.
 *
 * One number, shared by every surface, and deliberately equal to the API's
 * `AiRequestLimits::MAX_PROMPT_CHARS`. The four surfaces used to disagree —
 * the composer stopped at 2,000, a description read from a document at 4,000,
 * the editor chat at 2,000 and the field generator at nothing at all — none of
 * which matched the 20,000 the server has always accepted.
 *
 * The mismatch was not academic. The cap was enforced with `maxlength`, and a
 * paste longer than `maxlength` is truncated by the browser without a word:
 * the text simply arrives shorter than what was copied. Twenty-two percent of
 * every prompt ever typed into the composer landed on exactly 2,000 characters,
 * each one cut mid-word, and the authors who hit it re-submitted the same
 * clipped description several times over — twice into an outright failure —
 * with nothing on screen to suggest what was wrong.
 *
 * So the limit is now a *soft* one, checked in the UI rather than imposed by
 * the browser: text over the ceiling is kept, counted and reported, and only
 * submission is blocked. Losing an author's words is worse than telling them
 * there are too many.
 *
 * `test/unit/ai-prompt-limits.test.ts` pins this to the PHP constant, because a
 * client ceiling above the server's would trade silent truncation for a 422.
 */
export const AI_PROMPT_MAX_LENGTH = 20000

/**
 * Where the counter stops being decoration and starts being a warning. Well
 * clear of anything hand-typed — it exists for pasted specifications, which is
 * the only way this ceiling is reached in practice.
 */
export const AI_PROMPT_WARN_LENGTH = Math.round(AI_PROMPT_MAX_LENGTH * 0.9)

export function useAiPromptLimits() {
  /**
   * Characters over the ceiling, or 0. The count is what makes the message
   * actionable: "remove 340 characters" is a task, "too long" is a complaint.
   */
  function overBy(value) {
    return Math.max(0, String(value ?? '').length - AI_PROMPT_MAX_LENGTH)
  }

  function isOverLimit(value) {
    return overBy(value) > 0
  }

  function isNearLimit(value) {
    const length = String(value ?? '').length
    return length >= AI_PROMPT_WARN_LENGTH && length <= AI_PROMPT_MAX_LENGTH
  }

  return {
    AI_PROMPT_MAX_LENGTH,
    AI_PROMPT_WARN_LENGTH,
    overBy,
    isOverLimit,
    isNearLimit,
  }
}
