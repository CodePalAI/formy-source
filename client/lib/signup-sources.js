/**
 * The answers offered for "how did you hear about us".
 *
 * Kept in lockstep with `UserController::SIGNUP_SOURCES` on the API, which
 * validates every submission against the same list. Three surfaces read this:
 * the card that asks the question, the backoffice filter that segments on the
 * answer, and the label lookup that renders it — so it lives in one module
 * rather than being retyped in each. `test/unit/signup-source-wiring.test.ts`
 * fails if this list and the server's ever drift apart.
 *
 * An allowlist rather than free text because the whole point of the question is
 * counting cohorts, and one-off spellings destroy that. `other` is the escape
 * hatch and carries a short free-text note, stored as `other: <note>`.
 */
export const SIGNUP_SOURCE_KEYS = [
  'google_search',
  'facebook',
  'instagram',
  'linkedin',
  'tiktok',
  'youtube',
  'friend',
  'colleague',
  'blog_article',
  'ai_assistant',
  // Always last: it is the fallback, and reading it before the real answers
  // would make the list look like it starts with a shrug.
  'other',
]

/** i18n prefix for the labels of the keys above. */
export const SIGNUP_SOURCE_LABEL_PREFIX = 'welcome.source.options.'

/**
 * Fold a stored value back to its allowlist key.
 *
 * Free-text answers are persisted as the composite `other: <note>`, so the
 * raw column value is not always a key. Anything unrecognized is returned
 * untouched for the caller to humanize — legacy rows predate the allowlist and
 * hold whatever was typed at the time.
 */
export function signupSourceKey(value) {
  const parsed = parseOther(value)
  if (parsed === null) return null

  return parsed.isOther ? 'other' : parsed.raw
}

/**
 * The free-text note attached to an `other: <note>` answer, or null.
 */
export function signupSourceNote(value) {
  const parsed = parseOther(value)

  return parsed?.note || null
}

/**
 * Split a stored value into `{ raw, isOther, note }`, or null when there is no
 * answer at all.
 *
 * Matching on the bare `other:` prefix rather than `other: ` matters: a value
 * that arrives with an empty note would otherwise fold to the key `other:`,
 * which is in no allowlist, no label bundle and no filter — a silent extra
 * bucket in every breakdown.
 */
function parseOther(value) {
  if (typeof value !== 'string') return null

  const raw = value.trim()
  if (raw === '') return null

  if (raw !== 'other' && !raw.startsWith('other:')) {
    return { raw, isOther: false, note: null }
  }

  return { raw, isOther: true, note: raw.slice('other:'.length).trim() || null }
}

/**
 * Render a stored answer for an operator.
 *
 * Values are allowlist keys, so displaying the column raw shows Hebrew-speaking
 * operators `google_search`. The note on an `other` answer is the whole reason
 * that option exists, so it is kept alongside the translated label rather than
 * collapsed away. `translate` is the shared `translateEnum` helper, which falls
 * back to a humanized rendering for legacy free-text rows.
 */
export function signupSourceLabel(translate, t, value) {
  const key = signupSourceKey(value)
  if (key === null) return null

  const label = translate(t, SIGNUP_SOURCE_LABEL_PREFIX, key)
  const note = signupSourceNote(value)

  return note ? `${label} — ${note}` : label
}
