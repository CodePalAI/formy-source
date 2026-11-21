/**
 * Formy: turn a saved condition tree into something an author can read.
 *
 * The editor collapses a whole condition tree behind one button. Upstream
 * OpnForm labels that button `2 rules`, which says how much is configured and
 * nothing about *what* — so the only way to answer "what does this field
 * depend on again?" is to open the popover and re-read every row.
 *
 * This builds a flat, renderable summary instead: `שם מלא · שווה ל · דני`,
 * joined by the group's own and/or word. Rendering is left to the caller so a
 * field name can be a chip rather than a run of plain text.
 *
 * Deliberately display-only. Evaluation lives in `FormLogicConditionChecker.js`
 * and must stay the single source of truth for what a condition *does*.
 */

import { operatorNeedsValue } from './conditionValueRequirements.js'
import { resolveDateTimeFormat } from './date-format.js'
import { format as formatDate } from 'date-fns'

/**
 * Hebrew letters that are written bound to the word that follows them. A
 * comparator ending in one of these is mid-word, not mid-sentence.
 */
const BOUND_PREFIXES = new Set(['ל', 'מ', 'ב', 'כ', 'ש', 'ה', 'ו'])


/** Same span `MentionInput` writes and both condition checkers resolve. */
const MENTION_SPAN = /<span\b(?=[^>]*\bmention\b)[^>]*>.*?<\/span>/gis

const VALUE_MAX_LENGTH = 32

/**
 * Date comparators whose value is an actual date. The relative ones
 * (`within_past_x_days`, `at_least_x_days_ago`, …) take a plain *number of
 * days*, so formatting those as a calendar date would invent a meaning.
 */
const DATE_VALUE_OPERATORS = Object.freeze([
  'equals',
  'before',
  'after',
  'on_or_before',
  'on_or_after',
])

function attributeValue(html, attribute) {
  const match = html.match(new RegExp(`${attribute}=(["'])(.*?)\\1`, 'i'))
  return match?.[2] ?? null
}

function stripHtml(value) {
  return String(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function truncate(value) {
  if (value.length <= VALUE_MAX_LENGTH) return value
  return `${value.slice(0, VALUE_MAX_LENGTH - 1).trimEnd()}…`
}

/**
 * A date field stores an ISO timestamp, which is not what the author typed and
 * not what the form shows. Printing it raw put
 * `2026-08-01T09:30:00+03:00` in the middle of a Hebrew sentence; this renders
 * the same `dd/MM/yyyy` every other surface prints. A time-only field already
 * stores `09:30`, and the relative operators
 * (`within_past_x_days` and friends) take a plain day count, so both are left
 * exactly as stored.
 */
function describeDateValue(rawValue, property) {
  if (property?.time_only) return String(rawValue)

  const parsed = new Date(rawValue)
  if (Number.isNaN(parsed.getTime())) return String(rawValue)

  try {
    return formatDate(parsed, resolveDateTimeFormat(property))
  } catch {
    return String(rawValue)
  }
}

/**
 * A condition value can be a literal the author typed, or a mention span
 * pointing at another answer. The mention carries the referenced field's name
 * at authoring time, but that name goes stale the moment the field is renamed,
 * so the live property list wins whenever it still has the id.
 */
function describeValue(rawValue, properties, property = null, operator = null) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return null

  if (Array.isArray(rawValue)) {
    const parts = rawValue
      .map((entry) => describeValue(entry, properties, property, operator))
      .filter((entry) => entry !== null)
    return parts.length ? truncate(parts.join(', ')) : null
  }

  if (typeof rawValue === 'boolean') return null

  if (typeof rawValue === 'object') {
    const parts = Object.values(rawValue)
      .map((entry) => describeValue(entry, properties, property, operator))
      .filter((entry) => entry !== null)
    return parts.length ? truncate(parts.join(', ')) : null
  }

  const text = String(rawValue)

  if (text.includes('mention-field-id')) {
    const mentions = [...text.matchAll(MENTION_SPAN)].map((match) => match[0])
    let resolved = text
    mentions.forEach((mention) => {
      const fieldId = attributeValue(mention, 'mention-field-id')
      const fallbackName = attributeValue(mention, 'mention-field-name')
      const referenced = properties.find((candidate) => candidate.id === fieldId)
      resolved = resolved.replace(mention, ` ${referenced?.name || fallbackName || ''} `)
    })
    const plain = stripHtml(resolved)
    return plain ? truncate(plain) : null
  }

  if (property?.type === 'date' && DATE_VALUE_OPERATORS.includes(operator)) {
    return truncate(describeDateValue(text, property))
  }

  const plain = stripHtml(text)
  return plain ? truncate(plain) : null
}

function isGroup(node) {
  return Boolean(node) && typeof node === 'object' && node.operatorIdentifier !== undefined
}

/**
 * @param {object} node - a leaf `{ identifier, value: { operator, property_meta } }`
 * @returns {object|null} one renderable condition, or null when there is not
 *   even a field to name yet (a row the author added and abandoned).
 */
function describeLeaf(node, { properties, translate }) {
  const condition = node?.value
  const fieldId = condition?.property_meta?.id ?? node?.identifier
  if (!fieldId) return null

  const property = properties.find((candidate) => candidate.id === fieldId)
  const type = condition?.property_meta?.type ?? property?.type ?? null
  const operator = condition?.operator ?? null

  const operatorLabel = operator ? translate(`form_logic.comparators.${operator}`) : null
  const needsValue = Boolean(type && operator) && operatorNeedsValue(type, operator)
  const value = needsValue ? describeValue(condition?.value, properties, property, operator) : null

  return {
    kind: 'condition',
    fieldId,
    fieldName: property?.name || translate('form_logic.summary.deleted_field'),
    fieldType: type,
    fieldMissing: !property,
    operator: operatorLabel,
    value,
    // Hebrew comparators end in a bound prefix — "שווה ל", "גדול מ" — which is
    // a letter that attaches to the next word, not a word of its own. Rendered
    // as separate flex children they arrive with a space between them and the
    // preposition is left hanging, which is the tell of translated software.
    // The maqaf joins them the way Hebrew typography does.
    attachValue: Boolean(value) && BOUND_PREFIXES.has(operatorLabel?.slice(-1)),
    // Mirrors `hasCompleteConditions`: a row missing its operator, or missing a
    // value the operator needs, is dropped at submit time.
    incomplete: !operator || (needsValue && (condition?.value === undefined || condition?.value === null)),
  }
}

/**
 * Flatten a condition tree into a list of renderable parts.
 *
 * Parts are `condition`, `joiner` (the and/or between two siblings) and
 * `group-start` / `group-end` (rendered as brackets), in reading order.
 *
 * @param {object|null} tree - the stored condition tree
 * @param {object} options
 * @param {Array} options.properties - the form's current properties
 * @param {(key: string, named?: object) => string} options.translate - `t`
 * @param {number} [options.limit] - stop after this many conditions
 * @returns {{ parts: Array, total: number, truncated: boolean, incomplete: boolean }}
 */
export function buildConditionSummary(tree, { properties = [], translate, limit = 4 } = {}) {
  let total = 0
  let incomplete = false

  const build = (node, depth) => {
    if (!isGroup(node)) {
      const leaf = describeLeaf(node, { properties, translate })
      if (!leaf) return []
      total += 1
      if (leaf.incomplete) incomplete = true
      return [leaf]
    }

    const children = Array.isArray(node.children) ? node.children : []
    const rendered = children
      .map((child) => build(child, depth + 1))
      .filter((childParts) => childParts.length > 0)

    if (rendered.length === 0) return []

    const joiner = translate(`form_logic.operators.${node.operatorIdentifier || 'and'}`)
    const inner = rendered.flatMap((childParts, index) =>
      index === 0 ? childParts : [{ kind: 'joiner', text: joiner }, ...childParts],
    )

    // A bracket around a single condition says nothing, so it is unwrapped.
    if (depth > 0 && rendered.length > 1) {
      return [{ kind: 'group-start' }, ...inner, { kind: 'group-end' }]
    }

    return inner
  }

  const allParts = build(tree, 0)
  const parts = limitParts(allParts, limit)
  const shown = parts.filter((part) => part.kind === 'condition').length

  return {
    parts,
    total,
    shown,
    truncated: shown < total,
    incomplete,
  }
}

/**
 * Keep the first `limit` conditions and nothing dangling: no trailing joiner,
 * no bracket that never closes.
 */
function limitParts(parts, limit) {
  let seen = 0
  const kept = []

  for (const part of parts) {
    if (part.kind === 'condition') {
      if (seen === limit) break
      seen += 1
    }
    kept.push(part)
  }

  while (kept.length && kept[kept.length - 1].kind !== 'condition' && kept[kept.length - 1].kind !== 'group-end') {
    kept.pop()
  }

  let open = 0
  return kept
    .filter((part) => {
      if (part.kind === 'group-start') {
        open += 1
        return true
      }
      if (part.kind === 'group-end') {
        if (open === 0) return false
        open -= 1
        return true
      }
      return true
    })
    .concat(Array.from({ length: open }, () => ({ kind: 'group-end' })))
}

/**
 * Plain-text form of the same summary, for `title` tooltips and tests.
 */
export function conditionSummaryText(summary, translate) {
  const text = summary.parts
    .map((part) => {
      if (part.kind === 'joiner') return part.text
      if (part.kind === 'group-start') return '('
      if (part.kind === 'group-end') return ')'
      // Same maqaf the chip rendering uses, so the text a screen reader
      // announces matches the text on screen.
      const tail = part.attachValue
        ? `${part.operator}\u05be${part.value}`
        : [part.operator, part.value].filter(Boolean).join(' ')
      return [part.fieldName, tail].filter(Boolean).join(' ')
    })
    .join(' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')

  if (!summary.truncated) return text

  return `${text} ${translate('form_logic.summary.more', { count: summary.total - summary.shown })}`
}
