import { compactRepeaterEntries, isRepeaterEntryEmpty, repeaterChildFields, repeaterFlag, REPEATER_ENTRY_INDEX_KEY, REPEATER_MAX_CELLS_PER_SUBMISSION } from './repeater.js'
import { countComputedFields, extractFormulaReferences, MAX_COMPUTED_FIELDS, resolveLiveComputedValues } from './computed/timeDifference.js'
import { isRepeaterConditionSource, repeaterConditionsMet, repeaterDependencyPlan, repeaterFormProperties, repeaterReferenceKey } from './repeater-conditions.js'
import { isRepeaterValueUsable, repeaterConditionValue, repeaterSelectValue } from './repeater-cell.js'
import FormLogicPropertyResolver from './FormLogicPropertyResolver.js'
import { prunedAnswer } from './select-option-conditions.js'
import { resolvePrefillValue } from './prefill.js'

export function repeaterRootDefaults(formOrProperties, formData = {}) {
  const properties = repeaterFormProperties(formOrProperties)
  if (!properties.some(group => group?.type === 'repeater' && repeaterChildFields(group).some(child => child.show_when != null))) return {}
  const defaults = {}
  for (const field of properties) {
    if (!isRepeaterConditionSource(field) || field.type === 'computed' || !repeaterFlag(field.hidden)
      || (field.type === 'text' && (field.generates_uuid || field.generates_auto_increment_id))) continue
    const actions = Array.isArray(field.logic?.actions) ? field.logic.actions : []
    if (field.logic?.conditions && actions.some(action => ['show-block', 'hide-block'].includes(action))) continue
    const value = formData[field.id]
    if (Object.hasOwn(formData, field.id) && value !== undefined && value !== null && value !== ''
      && !(Array.isArray(value) && value.length === 0)) continue
    if (field.type === 'date' && field.prefill_today) {
      defaults[field.id] = resolvePrefillValue(field)
    } else if (field.prefill !== undefined && field.prefill !== null) {
      defaults[field.id] = field.prefill
    }
  }
  return defaults
}

/**
 * Derived read-outs only. Computed cells never write into the respondent payload.
 * The API recomputes every row from its real inputs, including hidden results.
 */
export function resolveLiveRepeaterEntries(property, entries, formProperties = [], formData = {}) {
  return resolveLiveRepeaterEntryStates(property, entries, formProperties, formData).map(state => state.values)
}

export function resolveLiveRepeaterEntryStates(property, entries, formProperties = [], formData = {}) {
  if (!Array.isArray(entries)) return []
  const context = evaluationContext(property, entries, formProperties, formData)
  return entries.map(entry => resolveEntryState(property, entry, context))
}

export const resolveRepeaterEntryStates = resolveLiveRepeaterEntryStates

/**
 * values is the effective answer, never a replacement for transient filling state.
 * Static hidden calculations are active but not visible. Inactive keys are absent.
 */
export function resolveRepeaterEntryState(property, rawEntry, formOrProperties = [], rootData = {}) {
  const entries = Array.isArray(rootData?.[property?.id]) ? rootData[property.id] : [rawEntry]
  return resolveEntryState(property, rawEntry, evaluationContext(property, entries, formOrProperties, rootData))
}

function evaluationContext(property, entries, formOrProperties, formData) {
  const formProperties = repeaterFormProperties(formOrProperties)
  const definitions = formProperties.some(field => field?.id === property?.id) ? formProperties : [...formProperties, property]
  formData = { ...formData, ...repeaterRootDefaults(definitions, formData) }
  const context = entryContext(property, formProperties, formData)
  const groups = [property, ...formProperties.filter(field => field?.type === 'repeater' && field.id !== property?.id)]
  const rows = groups.map(group => compactRepeaterEntries(group === property ? entries : formData[group.id], group))
  const cellsIn = (entry, group) => Math.max(1, repeaterChildFields(group).length, Object.keys(entry || {}).filter(key => key !== REPEATER_ENTRY_INDEX_KEY).length)
  const rawCells = groups.reduce((count, group, index) => count + rows[index].reduce((total, entry) => total + cellsIn(entry, group), 0), 0)
  if (rawCells <= REPEATER_MAX_CELLS_PER_SUBMISSION) return context
  // At most one raw row per allowed cell can be processed, even if conditions
  // discard every row. The server also checks the raw byte envelope.
  if (rows.reduce((count, groupRows) => count + groupRows.length, 0) > REPEATER_MAX_CELLS_PER_SUBMISSION) {
    return { ...context, withinBudget: false }
  }
  let effectiveCells = 0
  for (const [index, group] of groups.entries()) {
    const groupContext = group === property ? context : entryContext(group, formProperties, formData)
    for (const row of rows[index]) {
      const { values } = resolveEntryState(group, row, groupContext)
      if (!isRepeaterEntryEmpty(values, group)) effectiveCells += cellsIn(values, group)
      if (effectiveCells > REPEATER_MAX_CELLS_PER_SUBMISSION) return { ...context, withinBudget: false }
    }
  }
  return context
}

function entryContext(property, formProperties, formData) {
  const children = repeaterChildFields(property)
  const definitions = formProperties.some(field => field?.id === property?.id)
    ? formProperties.map(field => field?.id === property?.id ? property : field)
    : [...formProperties, property]
  const scoped = children.some(field => field.show_when !== null && field.show_when !== undefined)
  const topProperties = formProperties.filter(isRepeaterConditionSource)
  const logicInput = { ...formData }
  for (const field of topProperties) {
    if (field.type === 'computed') continue
    const value = Object.hasOwn(formData, field.id) ? formData[field.id] : (repeaterFlag(field.hidden) ? field.prefill ?? null : null)
    logicInput[field.id] = scoped
      ? repeaterConditionValue(field, value)
      : (field.type === 'select' ? repeaterSelectValue(field, value) : value)
  }
  let topComputed = resolveLiveComputedValues({ properties: definitions }, scoped ? logicInput : formData)
  const topValues = { ...formData }
  const unavailable = new Set()
  for (const field of topProperties) {
    if (field.type === 'computed') {
      topValues[field.id] = topComputed[field.id] ?? null
      continue
    }
    let value = logicInput[field.id]
    if (scoped) {
      const logicData = { ...logicInput, ...topComputed }
      const actions = Array.isArray(field.logic?.actions) ? field.logic.actions : []
      const conditionallyHidden = field.logic?.conditions && actions.some(action => ['show-block', 'hide-block'].includes(action))
        && new FormLogicPropertyResolver(field, logicData).isHidden()
      const pruned = field.type === 'select' ? prunedAnswer(field, value, logicData) : value
      if (conditionallyHidden || pruned !== value || !isRepeaterValueUsable({ ...field, allow_creation: field.allow_creation || field.allow_other }, value)) {
        unavailable.add(repeaterReferenceKey({ id: field.id, scope: 'form' }))
        value = null
      }
    }
    topValues[field.id] = field.type === 'select' ? repeaterSelectValue(field, value) : value
  }
  if (scoped) {
    topComputed = resolveLiveComputedValues({ properties: definitions }, topValues)
    for (const field of topProperties.filter(field => field.type === 'computed')) topValues[field.id] = topComputed[field.id] ?? null
    for (let pass = 0; pass < topProperties.length; pass += 1) {
      let changed = false
      for (const field of topProperties.filter(field => field.type === 'computed')) {
        const key = repeaterReferenceKey({ id: field.id, scope: 'form' })
        if (!unavailable.has(key) && extractFormulaReferences(field.formula).some(id => unavailable.has(repeaterReferenceKey({ id, scope: 'form' })))) {
          unavailable.add(key)
          topValues[field.id] = null
          changed = true
        }
      }
      if (!changed) break
    }
  }
  const childIds = new Set(children.map(field => field.id))
  const scopeProperties = [
    ...topProperties.filter(field => !childIds.has(field.id)).map(field => field.type === 'computed' ? { ...field, type: 'number' } : field),
    ...children,
  ]
  const withinBudget = countComputedFields(definitions) <= MAX_COMPUTED_FIELDS
  return { children, scopeProperties, topValues, unavailable, withinBudget, scoped, plan: repeaterDependencyPlan(property, formProperties) }
}

function resolveEntryState(property, rawEntry, context) {
  if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
    return { values: rawEntry, activeIds: [], visibleIds: [], requiredIds: [] }
  }
  const { children, scopeProperties, topValues, withinBudget, plan, scoped } = context
  const values = { ...rawEntry }
  const input = Object.fromEntries(children.map(field => [field.id, null]))
  const active = new Set()
  const unavailable = new Set(context.unavailable)
  const childById = new Map(children.map(field => [field.id, field]))
  const invalidIds = new Set(plan.invalidIds)
  for (const id of plan.order) {
    const field = childById.get(id)
    if (!field) continue
    const key = repeaterReferenceKey({ id, scope: 'item', repeater_id: property.id })
    const shown = field.show_when == null || (!invalidIds.has(id) && repeaterConditionsMet(field.show_when, input, topValues, unavailable))
    if (!shown) {
      delete values[id]
      unavailable.add(key)
      continue
    }
    active.add(id)
    if (field.type === 'computed') {
      const properties = scopeProperties.map(candidate => candidate.type === 'computed' && candidate.id !== id ? { ...candidate, type: 'number' } : candidate)
      const blocked = invalidIds.has(id) || extractFormulaReferences(field.formula).some(ref => unavailable.has(repeaterReferenceKey(
        childById.has(ref) ? { id: ref, scope: 'item', repeater_id: property.id } : { id: ref, scope: 'form' },
      )))
      const computed = withinBudget && !blocked
        ? resolveLiveComputedValues({ properties }, { ...topValues, ...input })
        : {}
      values[id] = input[id] = computed[id] ?? null
      if (blocked) unavailable.add(key)
    } else {
      const rawValue = repeaterFlag(field.hidden) ? field.prefill ?? null : rawEntry[id] ?? null
      const usable = !scoped || isRepeaterValueUsable(field, rawValue)
      const value = field.type === 'select' ? repeaterSelectValue(field, rawValue) : rawValue
      if (Object.hasOwn(rawEntry, id) || repeaterFlag(field.hidden)) values[id] = value
      input[id] = usable ? (scoped ? repeaterConditionValue(field, value) : value) : null
      if (!usable) unavailable.add(key)
    }
  }
  if (isRepeaterEntryEmpty(values, property)) {
    for (const field of children.filter(field => field.type === 'computed' && active.has(field.id))) values[field.id] = null
  }
  const activeIds = children.filter(field => active.has(field.id)).map(field => field.id)
  const visibleIds = children.filter(field => active.has(field.id) && !repeaterFlag(field.hidden)).map(field => field.id)
  const requiredIds = children.filter(field => visibleIds.includes(field.id) && field.type !== 'computed' && repeaterFlag(field.required)).map(field => field.id)
  return { values, activeIds, visibleIds, requiredIds }
}

/**
 * A transient source index follows a saved row through removals/reordering.
 * The API uses it only to retain trusted archived cells, then discards it.
 */
export function markStoredRepeaterEntries(property, entries) {
  const storedIds = [
    ...repeaterChildFields(property).filter(field => field.type === 'computed').map(field => field.id),
    ...(Array.isArray(property?.repeater?.removed_fields) ? property.repeater.removed_fields : []).map(field => field?.id),
  ].filter(Boolean)
  return entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.hasOwn(entry, REPEATER_ENTRY_INDEX_KEY)) return entry
    return storedIds.some(id => Object.hasOwn(entry, id)) ? { ...entry, [REPEATER_ENTRY_INDEX_KEY]: index } : entry
  })
}
