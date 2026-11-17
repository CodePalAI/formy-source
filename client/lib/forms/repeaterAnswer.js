/**
 * Reading a group answer back, everywhere the owner meets one.
 *
 * A group answer is a list of objects keyed by child field id. Every other
 * answer on a form is a scalar that survives being printed anywhere; this one
 * does not. Handed to the generic cell renderer it prints `[object Object]`,
 * and handed to a generic joiner it prints `a, 100, b, 100` — three budget
 * allocations flattened into six bare values with nothing saying which amount
 * belongs to which line.
 *
 * So there is one reader, shared by the submissions table, the card list, the
 * answer reader, and the PDF. Two copies would drift, and the direction they
 * drift in is one of them quietly dropping an entry — which, on a form that
 * exists to split an invoice across budget lines, is a missing allocation.
 *
 * This mirrors `App\Service\Forms\RepeaterDisplay` and
 * `App\Service\Forms\RepeaterSnapshot` on the API side. Two rules are copied
 * from it deliberately:
 *
 *  - **Child order comes from the definition, not from the answer's keys**, so
 *    two responses to the same group always read in the same order.
 *  - **`false` and `0` are answers.** An unchecked box inside an entry the
 *    respondent otherwise filled in is information, and an entry is "filled"
 *    on the same terms the server used when it decided how many report rows to
 *    write. If the table said two items where the spreadsheet has three, the
 *    owner has no way to tell which one is lying.
 *
 * Labels are read from the snapshot pinned to the response when it was
 * collected, falling back to today's definition. A response that allocated
 * money in March must keep the labels it was given in March, not the ones a
 * column was renamed to in July.
 */

import { format, parseISO } from 'date-fns'
import he from 'date-fns/locale/he/index.js'

import { resolveDateTimeFormat } from './date-format.js'
import { repeaterConfig } from './repeater.js'
import { resolveComputedDisplay } from './computed/timeDifference.js'

/** Matches `RepeaterSnapshot::META_KEY`. */
export const REPEATER_SNAPSHOT_KEY = 'repeaters'

/**
 * Where the flattened submission row carries its pinned group definitions.
 *
 * The submissions list flattens `FormSubmissionResource` down to `record.data`
 * — the answers, keyed by field id — and drops the envelope around it. The
 * snapshot has to travel with the row, and it has to travel under a key no
 * field id can collide with, exactly like `signing_status` already does.
 */
export const REPEATER_SNAPSHOT_ROW_KEY = 'repeater_snapshot'

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * The pinned definitions carried by a submission, whichever shape it arrives
 * in: the flattened table row, or a `FormSubmissionResource` with its `meta`
 * envelope still attached.
 */
export function repeaterSnapshotOf(submission) {
  if (!isRecord(submission)) return null

  const row = submission[REPEATER_SNAPSHOT_ROW_KEY]
  if (isRecord(row)) return row

  const meta = isRecord(submission.meta) ? submission.meta[REPEATER_SNAPSHOT_KEY] : null

  return isRecord(meta) ? meta : null
}

const snapshotGroup = (snapshot, groupId) => {
  const groups = isRecord(snapshot) ? snapshot.groups : null
  const group = isRecord(groups) ? groups[groupId] : null

  return isRecord(group) ? group : null
}

/**
 * The child definitions to read one stored answer with.
 *
 * Mirrors `RepeaterSnapshot::fieldsFor()`: the pinned snapshot wins, and the
 * live definition is the fallback for a response collected before snapshots
 * existed. Today's labels are a guess for those, but a better guess than a
 * bare id.
 */
export function repeaterReadFields(property, snapshot) {
  const group = snapshotGroup(snapshot, property?.id)
  const pinned = Array.isArray(group?.fields)
    ? group.fields.filter(field => isRecord(field) && field.id !== undefined && field.id !== null && field.id !== '')
    : []

  if (pinned.length > 0) return pinned

  const fields = repeaterConfig(property).fields.filter(field => field?.id)
  const activeIds = new Set(fields.map(field => String(field.id)))
  const archived = Array.isArray(property?.repeater?.removed_fields) ? property.repeater.removed_fields : []
  return [...fields, ...archived.filter(field => field?.id && !activeIds.has(String(field.id)))]
}

/**
 * How a group was labelled when the response was collected.
 */
export function repeaterReadName(property, snapshot) {
  const pinned = snapshotGroup(snapshot, property?.id)?.name

  if (typeof pinned === 'string' && pinned.trim() !== '') return pinned.trim()

  const live = property?.name

  return typeof live === 'string' && live.trim() !== '' ? live.trim() : ''
}

/**
 * The totals rule as it stood when the response was collected. An owner who
 * removes the rule later has not changed what was allocated.
 */
export function repeaterReadTotals(property, snapshot) {
  const group = snapshotGroup(snapshot, property?.id)
  const config = repeaterConfig(property)

  const pick = (pinned, live) => (typeof pinned === 'string' && pinned !== '' ? pinned : live)

  return group === null
    ? { totalField: config.totalField, totalLabel: config.totalLabel, entryLabel: config.entryLabel }
    : {
        totalField: pick(group.total_field, config.totalField),
        totalLabel: pick(group.total_label, config.totalLabel),
        entryLabel: pick(group.entry_label, config.entryLabel),
      }
}

/**
 * One cell as text.
 *
 * Mirrors `RepeaterDisplay::cellText()` for the shapes it handles, and formats
 * the two the server leaves to each surface: a boolean is a word, and a date
 * is shown the way the field itself is configured to show it.
 */
export function repeaterCellText(value, field = null, deps = {}) {
  const { t = null, locale = 'he' } = deps

  if (field?.type === 'computed') return resolveComputedDisplay(field, value, { locale }).text

  if (value === null || value === undefined) return ''

  if (typeof value === 'boolean') {
    if (typeof t === 'function') return t(value ? 'common.yes' : 'common.no')
    return value ? 'true' : 'false'
  }

  if (Array.isArray(value)) {
    return value
      .map(item => repeaterCellText(item, field, deps))
      .filter(part => part !== '')
      .join(', ')
  }

  if (isRecord(value)) {
    return Object.values(value)
      .map(item => repeaterCellText(item, null, deps))
      .filter(part => part !== '')
      .join(', ')
  }

  const text = String(value).trim()

  if (text !== '' && field?.type === 'date') return formatDateCell(text, field, locale)

  return text
}

const formatDateCell = (value, field, locale) => {
  try {
    const parsed = parseISO(value)
    if (Number.isNaN(parsed.getTime())) return value

    return format(parsed, resolveDateTimeFormat(field), locale === 'he' ? { locale: he } : undefined)
  } catch {
    return value
  }
}

/**
 * Discard anything that is not a filled entry, preserving order.
 *
 * Mirrors `RepeaterDisplay::normalize()`. The count this produces is the count
 * of report rows the response generates, so it must not diverge.
 */
export function repeaterFilledEntries(value) {
  if (!Array.isArray(value)) return []

  return value.filter(entry => (
    isRecord(entry) && Object.values(entry).some(cell => repeaterCellText(cell) !== '')
  ))
}

export function repeaterEntryCount(value) {
  return repeaterFilledEntries(value).length
}

/**
 * Label/value pairs for one entry, in the group's configured order.
 *
 * A cell whose child definition is gone entirely — not merely archived — is
 * still shown, unlabelled. Dropping it would quietly remove an answer the
 * respondent gave, which is the one thing a record must never do.
 */
export function repeaterEntryCells(entry, fields, deps = {}) {
  if (!isRecord(entry)) return []

  const cells = []
  const seen = new Set()

  for (const field of Array.isArray(fields) ? fields : []) {
    const id = field?.id === undefined || field?.id === null ? null : String(field.id)
    if (id === null || !Object.prototype.hasOwnProperty.call(entry, id)) continue

    seen.add(id)
    const text = repeaterCellText(entry[id], field, deps)
    if (text === '') continue

    const label = typeof field.name === 'string' && field.name.trim() !== '' ? field.name.trim() : ''
    cells.push({ id, label, text })
  }

  for (const [id, raw] of Object.entries(entry)) {
    if (seen.has(String(id))) continue
    const text = repeaterCellText(raw, null, deps)
    if (text === '') continue

    cells.push({ id: String(id), label: '', text })
  }

  return cells
}

/**
 * Every filled entry, ready to render: a stable key, its one-based position,
 * and its labelled cells.
 */
export function repeaterAnswerRows(value, fields, deps = {}) {
  return repeaterFilledEntries(value).map((entry, index) => ({
    key: `entry-${index}`,
    position: index + 1,
    cells: repeaterEntryCells(entry, fields, deps),
  }))
}

/**
 * A single line per entry, for surfaces with no room for a table.
 *
 * Mirrors `RepeaterDisplay::entryLines()`.
 */
export function repeaterEntryLines(value, fields, deps = {}) {
  return repeaterAnswerRows(value, fields, deps)
    .map(row => row.cells.map(cell => (cell.label === '' ? cell.text : `${cell.label}: ${cell.text}`)).join(', '))
    .filter(line => line !== '')
}

/**
 * How many decimals the nominated total column is written with.
 *
 * Must agree with the running total the respondent watched while filling in
 * (`RepeaterInput.vue`), because this is the same sum shown back to the owner
 * in the table, the answer reader and the PDF. Defaulting lower than the input
 * does would mean a respondent allocating 100.75 twice is told 201.50, and the
 * owner then reads 202 off the archived record — the one number on this
 * feature that has to be beyond argument.
 */
const decimalsOf = field => {
  const places = Number(field?.decimal_places)

  return Number.isFinite(places) && places >= 0 && places <= 6 ? Math.round(places) : 2
}

/**
 * One cell as a number, or null when it is not one.
 *
 * Mirrors `RepeaterValidationRule::toDecimal()`: blank, boolean and composite
 * cells contribute nothing. Reading them as `0` instead would be worse than
 * wrong — `Number('')` is `0` in JavaScript, so a group where nobody entered
 * an amount would report a confident total of 0.00 rather than admitting it
 * has no total to report.
 */
const numericCell = value => {
  if (value === null || value === undefined || typeof value === 'boolean' || Array.isArray(value) || isRecord(value)) {
    return null
  }

  if (typeof value === 'number') return Number.isFinite(value) ? value : null

  const text = String(value).trim()
  if (text === '') return null

  const numeric = Number(text)

  return Number.isFinite(numeric) ? numeric : null
}

/**
 * The sum of the column the owner nominated, or null when they nominated none.
 *
 * Summed with the same fixed-decimal correction the fill-time input and the
 * server validator use: 100.10 + 100.10 + 99.80 is not 300 in binary floating
 * point, and this feature exists to allocate money.
 */
export function repeaterAnswerTotal(value, fields, totals = {}) {
  const fieldId = totals?.totalField

  if (!fieldId) return null

  const field = (Array.isArray(fields) ? fields : []).find(candidate => String(candidate?.id) === String(fieldId)) || null
  const decimals = decimalsOf(field)
  const entries = repeaterFilledEntries(value)

  let sum = 0
  let counted = 0

  for (const entry of entries) {
    const numeric = numericCell(entry[fieldId])
    if (numeric === null) continue
    sum += numeric
    counted += 1
  }

  if (counted === 0) return null

  const rounded = Number(sum.toFixed(decimals))

  return {
    sum: rounded,
    decimals,
    formatted: rounded.toFixed(decimals),
    label: typeof totals?.totalLabel === 'string' && totals.totalLabel.trim() !== ''
      ? totals.totalLabel.trim()
      : (typeof field?.name === 'string' ? field.name.trim() : ''),
  }
}

/**
 * Everything a compact surface needs about one group answer: how many entries,
 * and the total if the owner asked for one. The table and the mobile card show
 * this and send the owner to the answer reader for the detail — a spreadsheet
 * pasted into a table cell is not a summary.
 */
export function repeaterAnswerSummary(value, property, snapshot) {
  const fields = repeaterReadFields(property, snapshot)
  const totals = repeaterReadTotals(property, snapshot)

  return {
    count: repeaterEntryCount(value),
    total: repeaterAnswerTotal(value, fields, totals),
  }
}
