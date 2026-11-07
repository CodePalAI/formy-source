/**
 * Authoring helpers for a repeatable field group.
 *
 * The editor panel owns layout and copy; this file owns the decisions — what a
 * starting configuration contains, which sibling fields may be totalled
 * against, what a new child field looks like. Kept separate because those
 * decisions are the part worth testing, and testing them through a mounted
 * settings panel would mean asserting on markup to find out whether the right
 * field type was created.
 */

import { generateUUID } from '~/lib/utils.js'
import {
  REPEATER_ALLOWED_CHILD_TYPES,
  REPEATER_CONTRACT_VERSION,
  REPEATER_MAX_CHILD_FIELDS,
  REPEATER_REJECTED_CHILD_KEYS,
  repeaterConfig,
  repeaterFlag,
} from './repeater.js'

/**
 * Child field ids are generated the same way top-level field ids are, because
 * they end up in the same places: a saved answer keyed by id, a spreadsheet
 * column derived from it, a validation error path pointing at it.
 */
export const newChildFieldId = () => generateUUID()

/**
 * A blank child field of the given type.
 *
 * `select` carries its own options container because `SelectOptionEditor`
 * writes to `field[field.type].options`, exactly as it does for a top-level
 * dropdown. Reusing that editor is the whole point: an owner who has edited
 * dropdown choices before has already learned this control.
 */
export function blankChildField(type = 'text', name = '') {
  const field = {
    id: newChildFieldId(),
    type: REPEATER_ALLOWED_CHILD_TYPES.includes(type) ? type : 'text',
    name,
  }

  if (field.type === 'select') {
    field.select = { options: [] }
    field.allow_creation = false
  }
  if (field.type === 'computed') {
    field.formula = ''
    field.mode = 'number'
    field.required = false
  }

  return field
}

/**
 * Starting configurations offered when a group is still empty.
 *
 * Ordinary field definitions, not a new kind of object and not a template
 * gallery — the owner edits them afterwards with the same controls as any
 * other field. Deliberately tiny: a group that opens with six fields teaches
 * the owner to delete rather than to build.
 *
 * The dropdown starts with no choices on purpose. Inventing plausible budget
 * categories would put text into a customer's live form that looks like their
 * own data and is not.
 */
export const REPEATER_STARTERS = [
  {
    id: 'category_amount',
    fields: () => [
      { ...blankChildField('select'), nameKey: 'category' },
      { ...blankChildField('number'), nameKey: 'amount' },
    ],
  },
  {
    id: 'participants',
    fields: () => [
      { ...blankChildField('text'), nameKey: 'full_name' },
      { ...blankChildField('email'), nameKey: 'email' },
    ],
  },
  {
    id: 'blank',
    fields: () => [{ ...blankChildField('text'), nameKey: 'item' }],
  },
]

/**
 * Resolves a starter into child fields, naming them through the caller's
 * translator so the copy lives in the language files rather than here.
 */
export function starterFields(starterId, translate) {
  const starter = REPEATER_STARTERS.find(entry => entry.id === starterId)
  if (!starter) return []

  return starter.fields().map(({ nameKey, ...field }) => ({
    ...field,
    name: translate(`editor.field_options.repeater.starter_field.${nameKey}`),
  }))
}

export function canAddChildField(property) {
  return repeaterConfig(property).fields.length < REPEATER_MAX_CHILD_FIELDS
}

/**
 * Child fields that can hold the per-entry number a group totals.
 *
 * Numbers and computed results: totalling a text field would mean parsing whatever the
 * respondent typed, and a total that silently skips "כ-100" is worse than no
 * total.
 */
export function totalCandidates(property) {
  return repeaterConfig(property).fields.filter(field => ['number', 'computed'].includes(field?.type))
}

/**
 * Top-level fields a group's total may be checked against.
 *
 * The group itself is excluded — a total cannot equal itself — as are the
 * other groups, whose answer is a list rather than a number. `computed` is
 * allowed because an invoice total is exactly the kind of thing an owner
 * already derives from other answers.
 */
export function totalComparisonCandidates(formProperties, groupId) {
  if (!Array.isArray(formProperties)) return []

  return formProperties.filter(field => (
    !!field
    && field.id !== groupId
    && ['number', 'computed'].includes(field.type)
  ))
}

/**
 * Strips settings that must not exist on a child field.
 *
 * Runs on save rather than on every keystroke, because most of these can only
 * arrive by way of a duplicated top-level field: an owner who copies a field
 * carrying `logic` or `generates_uuid` into a group should get the field, not
 * a rejected save with a message about a key they never saw.
 */
export function sanitizeChildField(field) {
  if (!field || typeof field !== 'object') return null

  const clean = { ...field }
  REPEATER_REJECTED_CHILD_KEYS.forEach((key) => {
    delete clean[key]
  })

  if (clean.type !== 'select') {
    delete clean.select
    delete clean.allow_creation
  }
  if (repeaterFlag(clean.hidden)) clean.required = false
  if (clean.type === 'computed') {
    clean.required = false
    delete clean.prefill
  }

  return clean
}

/**
 * Settings that stop making sense once their trigger is switched off.
 *
 * An owner who turns totals off and saves should not leave a
 * `total_must_equal` pointing at a field behind, waiting to be re-enabled
 * with a stale target. Returns a new object; callers assign the keys they
 * care about.
 */
export function normalizeRepeaterProperty(property) {
  const config = repeaterConfig(property)
  const fields = config.fields.map(sanitizeChildField).filter(Boolean)
  const version = fields.some(field => field.show_when || repeaterFlag(field.allow_creation))
    ? Math.max(REPEATER_CONTRACT_VERSION, property?.repeater?.version || 1)
    : property?.repeater?.version
  const totalField = fields.some(field => field.id === config.totalField && ['number', 'computed'].includes(field.type))
    ? config.totalField
    : null

  return {
    repeater: { ...(property?.repeater || {}), ...(version ? { version } : {}), fields },
    min_entries: config.minEntries,
    max_entries: config.maxEntries,
    total_field: totalField,
    total_must_equal: totalField ? config.totalMustEqual : null,
    total_label: totalField ? config.totalLabel : null,
  }
}

/** A formula inside an entry reads siblings first, then scalar form answers. */
export function repeaterReferenceProperties(formProperties, property) {
  const children = repeaterConfig(property).fields
  const childIds = new Set(children.map(field => field.id))
  const topLevel = (Array.isArray(formProperties) ? formProperties : []).filter(field => (
    field?.id
    && !childIds.has(field.id)
    && field.type !== 'repeater'
    && !field.type?.startsWith('nf-')
  ))
  // Parent calculations resolve outside the row. Traversing their formulas here
  // would mistake a same-id sibling for a parent input and invent a cycle.
  return [
    ...children,
    ...topLevel.map(field => field.type === 'computed' ? { ...field, type: 'number' } : field),
  ]
}
