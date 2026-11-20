/**
 * Configuration and live evaluation for computed time-difference fields.
 *
 * A time-difference field is an ordinary `computed` block whose `formula` is
 * *generated* as `{to} - {from}`. Keeping the generated formula in the same
 * `formula` key means the server evaluation path, the formula hash and the
 * submission integrity snapshot are untouched — the only server change needed
 * is coercing a `date` reference to epoch seconds.
 *
 * The stored value is therefore always a signed number of seconds. Formatting
 * happens at every display edge via `formatDuration`, so changing the display
 * format never rewrites historical submissions.
 */

import {
  DEFAULT_DURATION_FORMAT,
  DEFAULT_DURATION_STYLE,
  DURATION_FORMATS,
  DURATION_STYLES,
  formatDuration,
  isLtrDurationFormat,
} from './formatDuration.js'
import { evaluateArithmeticExpression } from './evaluateExpression.js'
import { applySelectOptionScores } from './optionScores.js'
import { isFullyNumeric } from '../phpNumeric.js'
import { dateAnswerParts, substituteDatePartReferences } from './dateParts.js'

/**
 * Caps mirrored from `ComputedFieldResolver` so the client refuses to display
 * a value the server would refuse to store.
 */
const REFERENCE_TOKEN_PATTERN = /\{([a-zA-Z0-9_-]+)\}/g
export const MAX_COMPUTED_FIELDS = 50
export const MAX_FORMULA_LENGTH = 1024
const MAX_DEPENDENCY_DEPTH = 16

export const COMPUTED_MODE_NUMBER = 'number'
export const COMPUTED_MODE_TIME_DIFFERENCE = 'time_difference'
export const COMPUTED_MODE_DATE_PART = 'date_part'
export const COMPUTED_MODES = Object.freeze([COMPUTED_MODE_NUMBER, COMPUTED_MODE_TIME_DIFFERENCE, COMPUTED_MODE_DATE_PART])

/**
 * What to render when the end instant precedes the start instant. Defaults to
 * `text` rather than `show`: a respondent who mis-picks the order should read
 * an explanation, not `-3 שעות ו-30 דקות`. This is the single largest source of
 * confusion for elapsed-time fields, so it is an explicit author decision.
 */
export const NEGATIVE_BEHAVIOR_TEXT = 'text'
export const NEGATIVE_BEHAVIOR_SHOW = 'show'
export const NEGATIVE_BEHAVIOR_HIDE = 'hide'
/**
 * Two hours-only endpoints carry no date, so a shift that runs 22:00 → 06:00
 * subtracts to −16h when the author means +8h. `overnight` reads a negative
 * result as "the end is on the next day" and adds a day to it. Offered only
 * for an hours-only pair: for dated endpoints a negative result really is the
 * wrong order, and there is nothing to infer.
 */
export const NEGATIVE_BEHAVIOR_OVERNIGHT = 'overnight'
export const NEGATIVE_BEHAVIORS = Object.freeze([
  NEGATIVE_BEHAVIOR_TEXT,
  NEGATIVE_BEHAVIOR_SHOW,
  NEGATIVE_BEHAVIOR_HIDE,
  NEGATIVE_BEHAVIOR_OVERNIGHT,
])

export const SECONDS_PER_DAY = 86400

/**
 * Turn a negative clock difference into the duration the author asked for.
 *
 * Applied where the value is *stored*, not only where it is rendered, so that
 * logic conditions, payment amounts and formulas that reference the field all
 * read the same 8 hours the submissions table shows. Wrapping in the display
 * layer alone would let "show the overtime question when the stay exceeds 6h"
 * silently compare against −16h.
 *
 * Takes the whole property rather than the bare behavior so the mode gate
 * cannot be forgotten by a caller: switching a field back to number mode
 * leaves `negative_behavior` behind on a property the editor no longer shows
 * it on, and `{price} - {discount}` must not quietly gain a day.
 *
 * Two clock times can never be more than a day apart, so a shortfall beyond
 * that is not a midnight crossing — it is a dated pair the option was never
 * meant for, and it is left alone for the caller to reject. Idempotent: a
 * wrapped value is positive and passes straight through.
 */
export function applyOvernightWrap(seconds, property) {
  if (!isTimeDifferenceField(property)) return seconds
  if (property?.negative_behavior !== NEGATIVE_BEHAVIOR_OVERNIGHT) return seconds
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return seconds
  if (seconds >= 0 || seconds <= -SECONDS_PER_DAY) return seconds
  return seconds + SECONDS_PER_DAY
}

/** `input` keeps the legacy disabled text box; `text` is a borderless read-out. */
export const DISPLAY_STYLE_INPUT = 'input'
export const DISPLAY_STYLE_TEXT = 'text'
export const DISPLAY_STYLES = Object.freeze([DISPLAY_STYLE_INPUT, DISPLAY_STYLE_TEXT])

/**
 * A computed field with no `mode` predates the guided builder. It is a raw
 * formula, so `number` is the only reading that preserves its behaviour.
 */
export const DEFAULT_COMPUTED_MODE = COMPUTED_MODE_NUMBER

/**
 * Legacy computed fields — and every number-mode one — keep the disabled input
 * they have always rendered as. Time-difference fields default to the
 * borderless read-out. Shared by the renderer and the authoring panel so the
 * selector can never show a different default than the form does.
 */
export function resolveComputedDisplayStyle(property) {
  if (DISPLAY_STYLES.includes(property?.display_style)) return property.display_style
  return isTimeDifferenceField(property) ? DISPLAY_STYLE_TEXT : DISPLAY_STYLE_INPUT
}

const FORMULA_PATTERN = /^\s*\{([a-zA-Z0-9_-]+)\}\s*-\s*\{([a-zA-Z0-9_-]+)\}\s*$/

export function isTimeDifferenceField(property) {
  return property?.type === 'computed' && property?.mode === COMPUTED_MODE_TIME_DIFFERENCE
}

/**
 * Time-difference reads "how long between `from` and `to`", so the arithmetic
 * is `to - from`. Written into the property's `formula` key.
 */
export function buildTimeDifferenceFormula(fromFieldId, toFieldId) {
  if (!fromFieldId || !toFieldId) return ''
  return `{${toFieldId}} - {${fromFieldId}}`
}

/**
 * Recover the endpoints from a generated formula. Used as a fallback when a
 * property carries a formula but lost its explicit `from_field`/`to_field`
 * (hand-edited JSON, or a form imported from an older export).
 */
export function parseTimeDifferenceFormula(formula) {
  const match = FORMULA_PATTERN.exec(String(formula || ''))
  if (!match) return null
  return { fromField: match[2], toField: match[1] }
}

/**
 * The two scales a `date` answer can be read on.
 *
 * `instant` is an absolute point in time (epoch seconds); `clock` is an
 * hours-only answer (`time_only`), which has no date and is therefore read as
 * seconds since midnight. Subtracting two values of the same scale is a
 * duration; subtracting across scales is meaningless, which is why
 * `buildComputedExpression` refuses it outright.
 */
export const REFERENCE_SCALE_INSTANT = 'instant'
export const REFERENCE_SCALE_CLOCK = 'clock'

/** @returns {'instant'|'clock'|null} null for anything that is not a date field. */
export function dateFieldScale(property) {
  if (property?.type !== 'date') return null
  return property?.time_only === true ? REFERENCE_SCALE_CLOCK : REFERENCE_SCALE_INSTANT
}

/**
 * Map of field id → scale, for date fields only. Everything absent from the
 * map falls through to plain numeric coercion.
 *
 * @returns {Object<string, 'instant'|'clock'>}
 */
export function referenceScalesById(properties) {
  const scales = {}

  for (const property of properties || []) {
    if (!property?.id) continue
    const scale = dateFieldScale(property)
    if (scale) scales[String(property.id)] = scale
  }

  return scales
}

/**
 * Only `date` fields can be endpoints — including hours-only ones, which pair
 * with each other to answer "how long between 09:00 and 17:30".
 *
 * Fields with `date_range` enabled hold a pair, of which the start is used, and
 * an hours-only field cannot be paired with a dated one. Both are surfaced as
 * hints rather than by hiding the field: excluding it would look like a bug to
 * an author who deliberately configured it that way.
 */
export function selectableDateFields(properties) {
  return (properties || []).filter((property) => property?.type === 'date' && property?.id)
}

/**
 * The endpoints of a time-difference field, paired with the scale each one
 * reads on. A missing scale means the endpoint no longer resolves to a date
 * field in this form.
 *
 * @returns {{from: 'instant'|'clock'|null, to: 'instant'|'clock'|null}}
 */
export function timeDifferenceEndpointScales(property, properties) {
  const { fromField, toField } = resolveTimeDifferenceEndpoints(property)
  const scales = referenceScalesById(properties)

  return {
    from: fromField ? (scales[String(fromField)] ?? null) : null,
    to: toField ? (scales[String(toField)] ?? null) : null,
  }
}

/** Whether both endpoints are hours-only, which is what unlocks `overnight`. */
export function isClockOnlyPair(property, properties) {
  const { from, to } = timeDifferenceEndpointScales(property, properties)
  return from === REFERENCE_SCALE_CLOCK && to === REFERENCE_SCALE_CLOCK
}

/**
 * The first two date fields that can actually be subtracted — the earliest
 * field in form order together with the next one on its scale. An hours-only
 * field and a dated one measure different things, so seeding the endpoints
 * with the first two date fields on the form would pre-select a pair that can
 * never compute.
 *
 * @returns {[object, object]|null} null when no two date fields share a scale.
 */
export function firstPairableDateFields(properties) {
  const fields = selectableDateFields(properties)

  for (let index = 0; index < fields.length; index += 1) {
    const from = fields[index]
    const scale = dateFieldScale(from)
    const to = fields.slice(index + 1).find((field) => dateFieldScale(field) === scale)

    if (to) return [from, to]
  }

  return null
}

export function resolveTimeDifferenceEndpoints(property) {
  const explicit = {
    fromField: property?.from_field || null,
    toField: property?.to_field || null,
  }
  if (explicit.fromField && explicit.toField) return explicit

  const parsed = parseTimeDifferenceFormula(property?.formula)
  return {
    fromField: explicit.fromField || parsed?.fromField || null,
    toField: explicit.toField || parsed?.toField || null,
  }
}

/**
 * Applied when the author first switches a field into time-difference mode, so
 * the defaults live on the property and both the client and the server read the
 * same strings. Notably `negative_text` is authored copy, not an i18n lookup:
 * that keeps the PHP formatter free of a translation catalogue.
 */
export function defaultTimeDifferenceConfig(locale = 'he') {
  const hebrew = String(locale || '').toLowerCase().startsWith('he')
  return {
    mode: COMPUTED_MODE_TIME_DIFFERENCE,
    output_format: DEFAULT_DURATION_FORMAT,
    duration_style: DEFAULT_DURATION_STYLE,
    hide_zero_units: true,
    negative_behavior: NEGATIVE_BEHAVIOR_TEXT,
    negative_text: hebrew ? 'שעת היציאה מוקדמת משעת הכניסה' : 'End time is before start time',
    empty_text: '',
    display_style: DISPLAY_STYLE_TEXT,
  }
}

function normalizeOption(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback
}

export function resolveDurationConfig(property, locale) {
  return {
    format: normalizeOption(property?.output_format, DURATION_FORMATS, DEFAULT_DURATION_FORMAT),
    style: normalizeOption(property?.duration_style, DURATION_STYLES, DEFAULT_DURATION_STYLE),
    hideZeroUnits: property?.hide_zero_units !== false,
    locale,
  }
}

/**
 * A datetime with no offset (`2026-07-30`, `2026-07-30 09:00`) is ambiguous.
 * V8 reads a bare date as UTC but a space-separated datetime as *local* time,
 * while the server's `strtotime` reads both in `config('app.timezone')` — UTC.
 * Normalising to an explicit `Z` is what keeps the live read-out equal to the
 * value the server stores a moment later.
 */
const ISO_DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?)(Z|[+-]\d{2}:?\d{2})?)?$/

function parseDateAnswer(raw) {
  if (!dateAnswerParts(raw)) return Number.NaN
  const text = String(raw).trim()
  const iso = ISO_DATETIME_PATTERN.exec(text)
  if (!iso) return Number.NaN

  if (!iso[2]) return Date.parse(`${iso[1]}T00:00:00Z`)

  const time = iso[2].length === 5 ? `${iso[2]}:00` : iso[2]
  const offset = iso[3]
    ? iso[3].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')
    : 'Z'

  return Date.parse(`${iso[1]}T${time}${offset}`)
}

/**
 * Parse a date answer into epoch seconds. Date inputs emit
 * `yyyy-MM-dd'T'HH:mm:ssXXX`, i.e. an offset-qualified instant, so both
 * endpoints resolve to an unambiguous absolute time and a DST boundary between
 * them cannot skew the difference.
 *
 * A numeric answer is read as epoch *seconds*, matching the server.
 */
export function dateAnswerToEpochSeconds(value) {
  const raw = Array.isArray(value) ? value[0] : (value && typeof value === 'object' ? value.start_date : value)
  if (raw === null || raw === undefined || raw === '') return null

  const parsed = typeof raw === 'number' ? raw * 1000 : parseDateAnswer(raw)
  if (!Number.isFinite(parsed)) return null

  return Math.floor(parsed / 1000)
}

/**
 * An hours-only (`time_only`) field stores a bare 24h `HH:mm`, so the only
 * honest reading is seconds since midnight. Anchoring it to "today" instead —
 * which is what the server's `strtotime('09:00')` used to do — makes the answer
 * depend on when it is evaluated, and two endpoints evaluated either side of
 * midnight would differ by a day.
 *
 * Anything that is not a bare clock time returns null: a `time_only` field
 * whose form has older, dated answers reads as empty everywhere else too.
 */
const CLOCK_ANSWER_PATTERN = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/

export function timeOnlyAnswerToSeconds(value) {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw !== 'string') return null

  const match = CLOCK_ANSWER_PATTERN.exec(raw.trim())
  if (!match) return null

  const hours = Number(match[1])
  if (hours > 23) return null

  return (hours * 3600) + (Number(match[2]) * 60) + Number(match[3] || 0)
}

/**
 * Coerce a `date` answer on the scale its field is configured for. A null scale
 * means the field configuration is unavailable (a legacy property that lost its
 * endpoints), so the answer's own shape decides — a bare `HH:mm` can only be a
 * clock time.
 */
export function dateReferenceToSeconds(value, scale) {
  if (scale === REFERENCE_SCALE_CLOCK) return timeOnlyAnswerToSeconds(value)
  if (scale === REFERENCE_SCALE_INSTANT) return dateAnswerToEpochSeconds(value)

  const clock = timeOnlyAnswerToSeconds(value)
  return clock === null ? dateAnswerToEpochSeconds(value) : clock
}

/**
 * Live client-side evaluation. Scoped deliberately to time-difference mode:
 * the expression is always a subtraction of two dates, so this needs no
 * arithmetic evaluator and cannot drift from the server's general one.
 *
 * @returns {number|null} Signed seconds, or null when either endpoint is unset.
 */
export function computeTimeDifferenceSeconds(property, formData, scalesById = {}) {
  if (!isTimeDifferenceField(property)) return null

  const { fromField, toField } = resolveTimeDifferenceEndpoints(property)
  if (!fromField || !toField) return null

  const fromScale = scalesById[String(fromField)] ?? null
  const toScale = scalesById[String(toField)] ?? null
  // Seconds-since-midnight minus epoch seconds is not a duration; the pair is
  // a misconfiguration, and an empty read-out beats a 20,000-hour one.
  if (fromScale && toScale && fromScale !== toScale) return null

  const from = dateReferenceToSeconds(formData?.[fromField], fromScale)
  const to = dateReferenceToSeconds(formData?.[toField], toScale)
  if (from === null || to === null) return null

  return to - from
}

/**
 * Live client-side values for every computed field in a form.
 *
 * Deliberately kept **out** of `form.data()`: the server discards any
 * client-supplied computed value and logs it as tampering, so writing these
 * into the submitted payload would desensitise a real security signal. They
 * are display-and-logic only; the server stays authoritative on submit.
 *
 * Mirrors `ComputedFieldResolver::resolveForForm` — same caps, same cycle and
 * self-reference guards, same "one unresolvable reference blanks the whole
 * field" rule — so what the respondent watches while typing is what gets
 * stored. Empty untouched read-outs are omitted; an existing saved result is
 * explicitly cleared when its input no longer resolves.
 *
 * @returns {Object<string, number|null>} field id → value
 */
export function resolveLiveComputedValues(form, formData) {
  const properties = form?.properties || []

  const computedFields = new Map()
  const scalesById = referenceScalesById(properties)

  for (const property of properties) {
    if (!property?.id) continue
    if (property.type === 'computed') computedFields.set(String(property.id), property)
  }

  if (computedFields.size === 0) return {}
  if (countComputedFields(properties) > MAX_COMPUTED_FIELDS) {
    return Object.fromEntries([...computedFields.keys()]
      .filter(id => Object.hasOwn(formData || {}, id))
      .map(id => [id, null]))
  }

  // Scored choice answers are points before anything reads them, so `{question}`
  // means the same thing here as it does on the server.
  const allowedIds = new Set(properties.filter(property => property?.id).map(property => String(property.id)))
  const input = Object.fromEntries(
    Object.entries(formData || {}).filter(([id]) => allowedIds.has(id)),
  )
  for (const property of properties) {
    if (property?.hidden && property.type !== 'computed' && !Object.hasOwn(input, property.id)) {
      input[property.id] = property.prefill ?? null
    }
  }
  const values = applySelectOptionScores(properties, input)
  for (const fieldId of computedFields.keys()) values[fieldId] = null
  const state = {}
  const resolved = {}

  for (const fieldId of computedFields.keys()) {
    const value = evaluateComputedField(fieldId, computedFields, values, state, 0, scalesById)
    // An edited answer must clear a previously stored result when its source
    // is emptied. Never fall back to a stale or client-supplied computed value.
    if (value !== null || Object.hasOwn(formData || {}, fieldId)) resolved[fieldId] = value
  }

  return resolved
}

export function countComputedFields(properties) {
  return (properties || []).reduce((count, field) => {
    if (field?.type === 'computed') return count + 1
    if (field?.type !== 'repeater' || !Array.isArray(field.repeater?.fields)) return count
    return count + field.repeater.fields.filter(child => child?.type === 'computed').length
  }, 0)
}

function evaluateComputedField(fieldId, computedFields, values, state, depth, scalesById) {
  if (depth > MAX_DEPENDENCY_DEPTH) {
    values[fieldId] = null
    state[fieldId] = 'done'
    return null
  }

  if (state[fieldId] === 'done') return toComputedNumber(values[fieldId])
  // A cycle resolves to nothing rather than throwing: the author sees an empty
  // read-out, which is exactly what the server will store.
  if (state[fieldId] === 'visiting') return null

  state[fieldId] = 'visiting'

  const property = computedFields.get(fieldId)
  const formula = typeof property?.formula === 'string' ? property.formula : ''

  // The formula is authoritative, exactly as on the server — including for a
  // time-difference field, whose generated `{to} - {from}` resolves through the
  // same date coercion. Only when it is missing does a time-difference field
  // fall back to its endpoints, so a legacy property that never had its formula
  // generated still shows a value.
  if (formula.trim() === '' && isTimeDifferenceField(property)) {
    const seconds = applyOvernightWrap(
      computeTimeDifferenceSeconds(property, values, scalesById),
      property,
    )
    values[fieldId] = seconds
    state[fieldId] = 'done'
    return seconds
  }

  // Counted in code points, matching the server's `mb_strlen`.
  if (formula.trim() === '' || [...formula].length > MAX_FORMULA_LENGTH) {
    values[fieldId] = null
    state[fieldId] = 'done'
    return null
  }

  for (const dependencyId of extractFormulaReferences(formula)) {
    if (dependencyId === fieldId) {
      values[fieldId] = null
      state[fieldId] = 'done'
      return null
    }
    if (computedFields.has(dependencyId)) {
      evaluateComputedField(dependencyId, computedFields, values, state, depth + 1, scalesById)
    }
  }

  const expression = buildComputedExpression(formula, values, scalesById)
  const result = applyOvernightWrap(
    expression === null ? null : evaluateArithmeticExpression(expression),
    property,
  )

  values[fieldId] = result
  state[fieldId] = 'done'
  return result
}

/**
 * Substitute every `{reference}` with the referenced answer as a number.
 *
 * A single unresolvable reference blanks the whole expression rather than
 * defaulting to zero — silently reading `{subtotal} + {tax}` as `subtotal + 0`
 * would present a wrong total as a correct one.
 *
 * A formula that mixes an hours-only date with a dated one is blanked for the
 * same reason: the two are on different scales, so the arithmetic would produce
 * a confidently wrong duration of roughly fifty years. This is reachable
 * without hand-editing — switching an existing endpoint to "hours only" does it
 * — so it has to fail closed.
 *
 * The server additionally runs `MentionParser` first, so a legacy formula built
 * from mention HTML resolves there but not here. That case degrades to no live
 * value rather than a wrong one: the leftover markup fails to tokenize, the
 * field is omitted, and the server's value is what the respondent finally sees.
 */
function buildComputedExpression(formula, values, scalesById) {
  formula = substituteDatePartReferences(formula, values, scalesById)
  if (formula === null) return null
  let hasMissingReference = false
  const usedScales = new Set()

  const resolved = formula.replace(REFERENCE_TOKEN_PATTERN, (_match, referenceId) => {
    const scale = scalesById[referenceId] ?? null
    if (scale) usedScales.add(scale)

    const numeric = scale === null
      ? toComputedNumber(values[referenceId])
      : dateReferenceToSeconds(values[referenceId], scale)

    if (numeric === null) {
      hasMissingReference = true
      return '0'
    }

    return `(${numberToExpressionLiteral(numeric)})`
  })

  if (hasMissingReference || usedScales.size > 1) return null

  const trimmed = resolved.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * The tokenizer accepts digits, `.` and operators only, so a number must not
 * reach it in exponential notation — which `String(1.7856e9)` does not produce
 * but `String(1e21)` does.
 *
 * `toFixed(0)` is not a defence against that: per ECMA-262 it falls back to
 * `ToString` for any `|value| >= 1e21`, so it re-introduces the exact notation
 * this function exists to avoid. Integers are therefore expanded through
 * `BigInt`, which is exact for every integral double and matches the digits
 * PHP's `number_format` produces in `ComputedFieldResolver`, keeping the live
 * preview and the stored value in agreement instead of blanking the preview.
 *
 * Non-integers cannot reach 1e21 — every double that large is integral — so the
 * six-decimal branch is unaffected.
 */
function numberToExpressionLiteral(value) {
  if (Number.isInteger(value)) return BigInt(value).toString()
  return String(Number(value.toFixed(6)))
}

export function extractFormulaReferences(formula) {
  if (typeof formula !== 'string') return []
  const references = new Set()
  for (const match of formula.matchAll(REFERENCE_TOKEN_PATTERN)) {
    if (match[1]) references.add(match[1])
  }
  return [...references]
}

export function hasComputedDependencyCycle(fieldId, properties) {
  const fields = new Map((properties || [])
    .filter(field => field?.type === 'computed' && field.id)
    .map(field => [field.id, field]))
  const visiting = new Set()
  const visited = new Set()
  function visit(id) {
    if (visiting.has(id)) return true
    if (visited.has(id) || !fields.has(id)) return false
    visiting.add(id)
    if (extractFormulaReferences(fields.get(id).formula).some(visit)) return true
    visiting.delete(id)
    visited.add(id)
    return false
  }
  return visit(fieldId)
}

/** Mirrors `ComputedFieldResolver::toNumeric`. */
export function toComputedNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value !== 'string') return null

  const normalized = value.replace(/,/g, '').trim()
  if (normalized === '') return null

  // The server's branch here is `is_numeric()`, which accepts an exponent. A
  // hand-rolled decimals-only pattern did not, so `1e3` fell through to the
  // "first number in the string" rule below and read as 1 while the server
  // stored 1000 — the respondent watched one total and a different one was
  // saved, which is the single thing this mirror exists to prevent.
  if (isFullyNumeric(normalized)) return Number(normalized)

  const match = /-?\d+(?:\.\d+)?/.exec(normalized)
  return match ? Number(match[0]) : null
}

const DISPLAY_TEMPLATE_TOKEN = '{value}'
export const DISPLAY_TEMPLATE_MAX_LENGTH = 255

/**
 * Whether a template is usable. A template without the `{value}` token would
 * swallow the computed number entirely, so we treat it as absent rather than
 * rendering a sentence with the answer missing — losing the value is a far
 * worse failure than ignoring a half-typed template.
 */
export function isValidDisplayTemplate(template) {
  return typeof template === 'string'
    && template.length <= DISPLAY_TEMPLATE_MAX_LENGTH
    && template.includes(DISPLAY_TEMPLATE_TOKEN)
}

/**
 * Wraps a rendered value in the author's sentence, e.g. `{value}` in
 * "שהיתם אצלנו {value}" becomes "שהיתם אצלנו 3 שעות ו-30 דקות".
 *
 * Applies to rendered *numbers* only. `empty_text` and `negative_text` are
 * already whole sentences the author wrote for those branches, so wrapping
 * them again would double the prose.
 */
export function applyDisplayTemplate(template, value) {
  if (!isValidDisplayTemplate(template)) return value
  return template.split(DISPLAY_TEMPLATE_TOKEN).join(value)
}

/**
 * Whether a computed field's stored value needs `resolveComputedDisplay`
 * before a human reads it.
 *
 * True for every time-difference field (seconds are unreadable) and for a
 * number-mode field carrying a display template — otherwise the sentence the
 * author wrote would appear in the form and the submissions table but not in
 * the CSV, the notification email or the PDF, so the same answer would read
 * differently depending on where it is opened.
 *
 * A bare number-mode value is deliberately left alone so exports keep the
 * numeric type they have always had.
 */
export function shouldHumanizeComputed(property) {
  if (property?.type !== 'computed') return false
  if (isTimeDifferenceField(property)) return true
  return isValidDisplayTemplate(property?.display_template)
}

/**
 * Single source of truth for what a computed field renders, used by the
 * fill-time read-out, the editor preview, mentions, the submissions table and
 * the exports.
 *
 * @returns {{text: string, isEmpty: boolean, isNegative: boolean, dir: string|null}}
 */
export function resolveComputedDisplay(property, rawValue, options = {}) {
  const locale = options.locale || 'he'
  const template = property?.display_template
  const hasTemplate = isValidDisplayTemplate(template)

  if (!isTimeDifferenceField(property)) {
    const raw = formatNumberModeValue(rawValue)
    // An empty number-mode value has nothing to wrap: rendering the sentence
    // around a blank would show "סה\"כ  ₪" before the respondent has answered.
    const text = raw === '' ? '' : applyDisplayTemplate(template, raw)
    return {
      text,
      isEmpty: text === '',
      isNegative: false,
      dir: hasTemplate && raw !== '' ? null : 'ltr',
    }
  }

  const config = resolveDurationConfig(property, locale)
  const emptyText = typeof property?.empty_text === 'string' ? property.empty_text : ''
  let seconds = toFiniteNumber(rawValue)

  if (seconds === null) {
    return { text: emptyText, isEmpty: emptyText === '', isNegative: false, dir: null }
  }

  if (seconds < 0) {
    const behavior = normalizeOption(
      property?.negative_behavior,
      NEGATIVE_BEHAVIORS,
      NEGATIVE_BEHAVIOR_TEXT,
    )

    if (behavior === NEGATIVE_BEHAVIOR_HIDE) {
      return { text: '', isEmpty: true, isNegative: true, dir: null }
    }

    // The resolver already wrapped a freshly computed value, so this is the
    // catch-up path: a submission stored before the author picked `overnight`
    // still holds the raw negative difference. Values beyond a full day are a
    // dated pair the option was never meant for, and fall back to the
    // explanation rather than rendering a still-negative "wrapped" duration.
    const wrapped = applyOvernightWrap(seconds, property)
    if (wrapped !== seconds) {
      seconds = wrapped
    } else if (behavior === NEGATIVE_BEHAVIOR_TEXT || behavior === NEGATIVE_BEHAVIOR_OVERNIGHT) {
      const text = typeof property?.negative_text === 'string' ? property.negative_text : ''
      return { text, isEmpty: text === '', isNegative: true, dir: null }
    }
  }

  const duration = formatDuration(seconds, config) ?? ''
  const text = duration === '' ? '' : applyDisplayTemplate(template, duration)
  return {
    text,
    isEmpty: text === '',
    isNegative: seconds < 0,
    // Worded durations are natural language and must follow the form's
    // direction; `03:30` and `3.5` are numeric read-outs that flip when
    // rendered RTL, so they are pinned left-to-right. A template turns even
    // those into a sentence, which must follow the form instead — the digits
    // themselves still resolve left-to-right under the bidi algorithm.
    dir: !hasTemplate && isLtrDurationFormat(config.format) ? 'ltr' : null,
  }
}

/**
 * Render a number-mode value the way PHP casts a float to string.
 *
 * `0.1 + 0.2` is `0.30000000000000004` in binary floating point. PHP's default
 * `precision=14` prints that as `0.3`, so without matching it the respondent
 * would watch a live total that reads differently from the one the server
 * stores a moment later.
 */
function formatNumberModeValue(rawValue) {
  if (rawValue === null || rawValue === undefined) return ''
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return ''
    return String(Number(rawValue.toPrecision(14)))
  }
  return String(rawValue)
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
