/**
 * Bidi helpers for the Hebrew (RTL) UI.
 *
 * The app shell sets `dir="rtl"` on the document, so the Unicode bidi
 * algorithm resolves every string against an RTL base direction. Runs that a
 * human still reads left-to-right — numeric ranges, ratios, arithmetic — are
 * built from *neutral* characters (`-`, `/`, `×`, `=`, `%`, `₪`) that do not
 * bind their operands together, so the algorithm lays their parts out
 * right-to-left and `₪1,000 × 18% = ₪180` reaches the screen as
 * `₪180 = 18% × ₪1,000`.
 *
 * Prefer plain markup (`<span dir="ltr">`) when the expression already has its
 * own element. Use `ltr()` for expressions embedded in a Hebrew string that is
 * rendered as text, where there is no element to hang `dir` on.
 */

/** Left-to-Right Isolate. Opens a run laid out LTR, isolated from its context. */
const LRI = '\u2066'

/** First Strong Isolate. Opens a run whose direction is taken from its own first strong character. */
const FSI = '\u2068'

/** Pop Directional Isolate. Closes the innermost isolate. */
const PDI = '\u2069'

/**
 * Wraps `text` in an LTR isolate so it renders left-to-right without
 * disturbing the direction of the surrounding sentence.
 *
 * @param {string} text
 * @returns {string}
 */
export function ltr(text) {
  const value = text == null ? '' : String(text)
  return value === '' ? '' : `${LRI}${value}${PDI}`
}

/**
 * Wraps `text` in a *direction-agnostic* isolate: the run is laid out according
 * to its own first strong character, sealed off from the sentence around it.
 *
 * Use this for interpolated values whose language is not known at authoring
 * time — a user's name, a filename, an integration's label. `ltr()` is wrong
 * for those: forcing an LTR base onto Hebrew text mirrors its brackets and
 * strands its punctuation.
 *
 * The failure it prevents is a list: `Zapier, Google Sheets, מורנינג (חשבונית
 * ירוקה)` inside an RTL sentence has bidi-*neutral* separators between runs of
 * opposite direction, so the commas resolve to the paragraph direction and the
 * items are laid out in an order nobody wrote.
 *
 * @param {string} text
 * @returns {string}
 */
export function isolate(text) {
  const value = text == null ? '' : String(text)
  return value === '' ? '' : `${FSI}${value}${PDI}`
}

/**
 * Strips directional isolate characters. Useful for assertions, tests and any
 * place that compares rendered copy against a source string.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripBidiControls(text) {
  return text == null ? '' : String(text).replace(/[\u2066-\u2069]/g, '')
}

/**
 * Strips every bidi mark and control (LRM, RLM, embeddings, overrides and
 * isolates) from text a machine reads, such as JSON-LD. On screen they keep
 * Latin runs in order; in structured data they are noise.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripBidiMarks(text) {
  return text == null ? '' : String(text).replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
}

/**
 * A one-to-three letter Hebrew prefix written with a hyphen before a Latin word
 * ("ל-monday.com", "וב-Make"), plus whatever trails that word up to the next
 * space. Browsers may break a line after the hyphen, which strands "ל-" at the
 * end of a line where it reads as a typo.
 */
export const HEBREW_PREFIXED_LATIN = /((?<![\u05D0-\u05EA])[\u05D0-\u05EA]{1,3}-[A-Za-z0-9][^\s]*)/

/**
 * Splits `text` into ordered `{ text, keep }` parts, where every prefixed Latin
 * word is its own part with `keep: true`. Render those parts with
 * `white-space: nowrap`; joining every part's `text` gives back the input.
 *
 * @param {string} text
 * @returns {{ text: string, keep: boolean }[]}
 */
export function splitHebrewPrefixedLatin(text) {
  return String(text ?? '')
    .split(HEBREW_PREFIXED_LATIN)
    .filter(Boolean)
    .map((part) => ({ text: part, keep: HEBREW_PREFIXED_LATIN.test(part) }))
}

/** Any Hebrew or Arabic letter. */
const RTL_LETTER = /[\u0590-\u05FF\u0600-\u06FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u

/**
 * A text field's `dir`, for free text that may be written in either language
 * (names, titles, descriptions, messages, search terms).
 *
 * - Empty: `undefined`, so the attribute is left off and the field inherits the
 *   page (or the form) direction. Every engine (Chromium, WebKit, Gecko)
 *   resolves an empty `dir="auto"` field to left to right, which puts a Hebrew
 *   placeholder and the caret against the left edge with its quotes and dots
 *   turned around.
 * - Any Hebrew or Arabic letter: `rtl`. `dir="auto"` takes the *first* strong
 *   letter, so "Zoom עם הלקוח" or "PDF לא נגיש" would be laid out left to right
 *   and read back to front by the Hebrew reader who typed it.
 * - Anything else: `auto`, so "Customer service!" reads left to right with its
 *   punctuation where it was typed rather than flipped to the other end.
 *
 * @param {unknown} value
 * @returns {'rtl' | 'auto' | undefined}
 */
export function fieldDir(value) {
  const text = String(value ?? '')
  if (!text.trim()) return undefined
  return RTL_LETTER.test(text) ? 'rtl' : 'auto'
}

/**
 * Input types whose content is left to right by definition: addresses, secrets,
 * numbers, and the browser's own date/time/colour widgets. In an RTL field the
 * neutral characters in them (`@`, `.`, `+`, `-`, `:`) take the paragraph
 * direction and move: `+972 50` is shown as `972 50+`, `dana@x.co.il.` as
 * `.dana@x.co.il`.
 */
export const LTR_INPUT_TYPES = new Set([
  'color',
  'date',
  'datetime-local',
  'email',
  'month',
  'number',
  'password',
  'tel',
  'time',
  'url',
  'week',
])

/**
 * The `dir` a text-entry control should carry.
 *
 * 1. An explicit `dir` from the caller always wins.
 * 2. An inherently left-to-right `type` (see `LTR_INPUT_TYPES`) is `ltr`.
 * 3. Free text follows `fieldDir` once filled, and `fallback` (the page's or
 *    the form's direction) while empty.
 *
 * @param {{ dir?: string | null, type?: string | null, value?: unknown, fallback?: string | null }} options
 * @returns {string | undefined}
 */
export function inputDir({ dir = null, type = null, value = null, fallback = null } = {}) {
  if (dir) return dir
  if (type && LTR_INPUT_TYPES.has(String(type).toLowerCase())) return 'ltr'
  return fieldDir(value) || fallback || undefined
}
