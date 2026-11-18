/**
 * Client mirror of `api/app/Service/Forms/RepeaterSchema.php`.
 *
 * A repeatable field group ("רשימת פריטים") lets a respondent add several
 * entries of the same small shape in one submission — three budget lines on
 * one invoice, four participants on one registration — without the owner
 * duplicating fields or the respondent filling the form more than once.
 *
 * Both halves have to agree on the same closed contract, because the editor
 * offers what the API will accept and the respondent input renders what the
 * row projection will later fan out. A limit that exists on only one side is
 * a limit the author discovers by having a save rejected.
 *
 * Keep in sync with the PHP file above. The API is authoritative: this copy
 * exists so the editor can refuse early and explain in Hebrew, not so it can
 * decide anything the server does not also enforce.
 */

export const REPEATER_TYPE = 'repeater'
export const REPEATER_CONTRACT_VERSION = 2
export const REPEATER_FREE_CHOICE_MAX_LENGTH = 1000

/** Feature key in `workspace.features` and in the deployment flag payload. */
export const REPEATER_FEATURE = 'repeatable_groups'

/**
 * Child field types an owner may place inside a group.
 *
 * Closed on purpose. Repeating a file upload, a signature or a payment would
 * multiply irreversible side effects per entry; repeating a generated id
 * would mint colliding ids inside one submission. Those are excluded because
 * they are wrong inside a group, not because they are unfinished.
 */
export const REPEATER_ALLOWED_CHILD_TYPES = [
  'text',
  'number',
  'select',
  'date',
  'email',
  'phone_number',
  'checkbox',
  'url',
  'computed'
]

/** Closed definition keys, shared by authoring preflight and safe field moves. */
export const REPEATER_ALLOWED_CHILD_KEYS = Object.freeze([
  'id',
  'name',
  'type',
  'required',
  'placeholder',
  'help',
  'help_position',
  'width',
  'prefill',
  'hidden',
  'max_char_limit',
  'min_value',
  'max_value',
  'with_time',
  'date_format',
  'use_toggle_switch',
  'select',
  'allow_creation',
  'show_when',
  'multi_lines',
  'disable_past_dates',
  'disable_future_dates',
  'time_only',
  'time_format',
  'decimal_places',
  'use_simple_text_input',
  'show_char_limit',
  'option_display_mode',
  'option_image_size',
  'formula',
  'mode',
  'from_field',
  'to_field',
  'date_field',
  'date_part',
  'output_format',
  'duration_style',
  'hide_zero_units',
  'negative_behavior',
  'negative_text',
  'empty_text',
  'display_template',
  'display_style',
])

/** Options that must never be enabled on a child field. */
export const REPEATER_REJECTED_CHILD_KEYS = [
  'generates_uuid',
  'generates_auto_increment_id',
  'auto_increment_prefix',
  'auto_increment_min_digits',
  'secret_input',
  'remember_on_device',
  'option_scores_enabled',
  'logic',
  'suggest_past_answers',
  'date_range',
  'allow_other',
  'other_label',
  'other_placeholder',
  'without_dropdown',
  'min_selection',
  'max_selection',
  'multiple',
  'repeater',
  'max_file_size',
  'allowed_file_types'
]

/** Default cap on entries per group, overridable per field by the owner. */
export const REPEATER_DEFAULT_MAX_ENTRIES = 20

/** Hard platform ceiling. An owner may lower the cap; nobody may raise it. */
export const REPEATER_ENTRIES_CEILING = 100

/** Maximum child fields in one group. */
export const REPEATER_MAX_CHILD_FIELDS = 10
export const REPEATER_ENTRY_INDEX_KEY = '__formy_entry_index'

/** Repeated cells (entries × child fields) one submission may carry. */
export const REPEATER_MAX_CELLS_PER_SUBMISSION = 1000

export function repeaterFlag(value) {
  return value === true || value === 1 || value === '1'
}

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function isRepeater(property) {
  return !!property && property.type === REPEATER_TYPE
}

/**
 * Normalise a group's configuration, applying the platform bounds so the
 * editor, the input and the preview never disagree about what is allowed.
 */
export function repeaterConfig(property) {
  const fields = Array.isArray(property?.repeater?.fields)
    ? property.repeater.fields.filter(field => !!field && typeof field === 'object')
    : []

  let maxEntries = toInt(property?.max_entries, REPEATER_DEFAULT_MAX_ENTRIES)
  maxEntries = Math.max(1, Math.min(maxEntries, REPEATER_ENTRIES_CEILING))

  let minEntries = toInt(property?.min_entries, 1)
  minEntries = Math.max(0, Math.min(minEntries, maxEntries))

  return {
    fields,
    minEntries,
    maxEntries,
    addLabel: property?.add_label || null,
    entryLabel: property?.entry_label || null,
    totalField: property?.total_field || null,
    totalMustEqual: property?.total_must_equal || null,
    totalLabel: property?.total_label || null
  }
}

export function repeaterChildFields(property) {
  return repeaterConfig(property).fields
}

/** Authoring advice only; live visibility never overrides an explicit list minimum. */
export function repeaterDefinitionAvailability(property) {
  const inputs = repeaterChildFields(property).filter(field => field.type !== 'computed' && !repeaterFlag(field.hidden))
  const actions = Array.isArray(property?.logic?.actions) ? property.logic.actions : []
  const requiresInput = (repeaterFlag(property?.required) || actions.includes('require-answer'))
    && (!repeaterFlag(property?.hidden) || actions.includes('show-block'))
    && property?.pdf_display_mode !== 'pdf_only'
  const hasInput = inputs.length > 0
  const hasUnconditionalInput = inputs.some(field => field.show_when == null)
  let warning = null
  if (requiresInput && !hasInput) {
    warning = 'ברשימה שחייבים למלא צריך להיות לפחות שדה קלט אחד שיכול להיות גלוי. הוסיפו שאלה, בטלו הסתרה קבועה של שאלה קיימת, או בטלו את חובת המילוי של הרשימה.'
  } else if (requiresInput && !hasUnconditionalInput) {
    warning = 'כל שאלות הקלט ברשימה מוצגות לפי תנאי. ודאו שיש שאלה זמינה בכל מצב שבו הרשימה חובה, או הגדירו מתי הרשימה מוצגת או נדרשת. אפשר גם לבטל את חובת המילוי של הרשימה.'
  }
  return { requiresInput, hasInput, hasUnconditionalInput, warning }
}

/**
 * A blank entry: every child key present with an empty value, so the shape a
 * respondent starts from is the same shape the server validates. Building it
 * lazily from whatever the user touched would let an untouched entry arrive
 * missing keys the projection expects.
 */
export function blankRepeaterEntry(property) {
  const entry = {}
  for (const field of repeaterChildFields(property)) {
    if (!field?.id || field.type === 'computed') continue
    entry[field.id] = field.type === 'checkbox' ? false : null
  }
  return entry
}

/**
 * Is an entry entirely untouched? Used to let a respondent leave a spare row
 * behind without it becoming an empty reporting row, and to decide whether a
 * "remove" needs confirming.
 */
export function isRepeaterEntryEmpty(entry, property = null) {
  if (!entry || typeof entry !== 'object') return true
  const fields = property ? repeaterChildFields(property) : []
  const archived = Array.isArray(property?.repeater?.removed_fields) ? property.repeater.removed_fields : []
  const ignored = new Set([REPEATER_ENTRY_INDEX_KEY])
  const activeById = new Map(fields.map(field => [String(field.id), field]))
  const seen = new Set()
  // A re-added field uses its current definition, not its archived type/visibility.
  for (const field of [...fields, ...archived]) {
    if (field?.id === undefined || field.id === null || field.id === '') continue
    const id = String(field.id)
    if (seen.has(id)) continue
    seen.add(id)
    const hidden = repeaterFlag(field.hidden)
    if (field.type === 'computed' || hidden) ignored.add(id)
  }
  return Object.entries(entry).every(([id, value]) => {
    if (ignored.has(id)) return true
    if (value === null || value === undefined) return true
    if (value === false) return !activeById.has(id) || activeById.get(id).type === 'checkbox'
    if (typeof value === 'string') return value.trim() === ''
    if (Array.isArray(value)) return !activeById.has(id) && value.length === 0
    return false
  })
}

/**
 * Drop entries the respondent never filled in, preserving order. Applied on
 * submit so a form that opens with three blank rows does not report three
 * blank rows.
 */
export function compactRepeaterEntries(entries, property = null) {
  if (!Array.isArray(entries)) return []
  return entries.filter(entry => !isRepeaterEntryEmpty(entry, property))
}

/**
 * Plan-countable field weight: the group itself plus each configured child.
 * Entries added at fill time never count.
 */
export function repeaterPlanFieldCount(property) {
  if (!isRepeater(property)) return 1
  return 1 + repeaterChildFields(property).length
}

/**
 * Exact decimal, scaled to an integer, or null when the value is not a usable
 * number. Mirrors `RepeaterValidationRule::toDecimal` in PHP.
 *
 * Booleans, arrays, blanks and anything non-numeric are "no answer", not zero:
 * a row the respondent has not reached yet must not drag the total down.
 */
function repeaterDecimalParts(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || Array.isArray(value)) return null

  const text = String(value).trim()
  if (text === '') return null
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return null

  // A float arriving as a JS number has no exact decimal spelling, so take the
  // same fixed six-place representation the server takes for a PHP float.
  const normalised = typeof value === 'number' && !Number.isInteger(value)
    ? value.toFixed(6)
    : (/e/i.test(text) ? Number(text).toFixed(6) : text)

  const [wholeText, fractionText = ''] = normalised.replace(/^[+]/, '').split('.')
  const negative = wholeText.startsWith('-')
  const digits = `${wholeText.replace('-', '') || '0'}${fractionText}`

  return { units: BigInt(digits) * (negative ? -1n : 1n), scale: fractionText.length }
}

function repeaterRescale(parts, scale) {
  return parts.units * 10n ** BigInt(scale - parts.scale)
}

/**
 * The totals guard, decided exactly.
 *
 * The server compares these amounts as exact decimals, because the person
 * filling this in is reconciling money. Deciding the on-screen hint in binary
 * floating point instead lets the two disagree, and the respondent loses that
 * argument twice: the form tells them the lines add up, and then the server
 * refuses the submission for a difference the form said was not there.
 *
 * Returns `null` when no guard applies, so a caller can tell "balanced" from
 * "nothing to check". `remaining` is expected minus sum, exact.
 */
function repeaterCells(entries, totalFieldId) {
  return (Array.isArray(entries) ? entries : [])
    .map(entry => (entry && typeof entry === 'object' && !Array.isArray(entry) ? repeaterDecimalParts(entry[totalFieldId]) : null))
    .filter(cell => cell !== null)
}

/**
 * The running total of one column across the entries, summed exactly.
 * Zero when nothing in the column is a usable number.
 */
export function repeaterEntriesSum(entries, totalFieldId) {
  if (!totalFieldId) return 0

  const cells = repeaterCells(entries, totalFieldId)
  if (cells.length === 0) return 0

  const scale = Math.max(...cells.map(cell => cell.scale))
  const sum = cells.reduce((total, cell) => total + repeaterRescale(cell, scale), 0n)

  return Number(sum) / 10 ** scale
}

export function repeaterTotalState(entries, totalFieldId, expected) {
  if (!totalFieldId) return null

  const target = repeaterDecimalParts(expected)
  if (target === null) return null

  const cells = repeaterCells(entries, totalFieldId)
  if (cells.length === 0) return null

  const scale = Math.max(target.scale, ...cells.map(cell => cell.scale))
  const sum = cells.reduce((total, cell) => total + repeaterRescale(cell, scale), 0n)
  const remaining = repeaterRescale(target, scale) - sum
  const divisor = 10 ** scale

  return {
    balanced: remaining === 0n,
    over: remaining < 0n,
    sum: Number(sum) / divisor,
    expected: Number(repeaterRescale(target, scale)) / divisor,
    remaining: Number(remaining) / divisor
  }
}
