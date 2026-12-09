import clonedeep from '~/lib/cloneDeep'
import integrationsList from '~/data/forms/integrations.json'
import blocksTypes from '~/data/blocks_types.json'
import {
  REPEATER_ALLOWED_CHILD_TYPES,
  REPEATER_CONTRACT_VERSION,
  REPEATER_DEFAULT_MAX_ENTRIES,
  REPEATER_ENTRIES_CEILING,
  REPEATER_ENTRY_INDEX_KEY,
  REPEATER_MAX_CHILD_FIELDS,
  repeaterChildFields,
  repeaterPlanFieldCount,
  repeaterFlag,
} from './repeater.js'
import {
  isRepeaterConditionSource,
  mapRepeaterConditionReferences,
  REPEATER_CONDITION_VERSION,
  validateRepeaterDependencies,
} from './repeater-conditions.js'
import { MAX_CONDITION_DEPTH } from './FormLogicConditionChecker.js'
import {
  countComputedFields,
  extractFormulaReferences,
  MAX_COMPUTED_FIELDS,
  MAX_FORMULA_LENGTH,
} from './computed/timeDifference.js'

// Unlike normalization, a move must account for every configured setting.
// Keep this closed set aligned with RepeaterSchema::ALLOWED_CHILD_KEYS.
const CHILD_KEYS = new Set([
  'id', 'name', 'type', 'required', 'placeholder', 'help', 'help_position',
  'width', 'prefill', 'hidden', 'max_char_limit', 'min_value', 'max_value',
  'with_time', 'date_format', 'use_toggle_switch', 'select', 'multi_lines',
  'disable_past_dates', 'disable_future_dates', 'time_only', 'time_format',
  'decimal_places', 'use_simple_text_input', 'show_char_limit',
  'option_display_mode', 'option_image_size', 'formula', 'mode', 'from_field',
  'to_field', 'date_field', 'date_part', 'output_format', 'duration_style',
  'hide_zero_units', 'negative_behavior', 'negative_text', 'empty_text',
  'display_template', 'display_style', 'allow_creation', 'show_when',
])

const FIELD_REFERENCE_KEYS = new Set([
  'field', 'field_id', 'fieldId', 'source_field', 'source_field_id',
  'from_field', 'to_field', 'date_field', 'total_must_equal',
  'email_field_id', 'phone_field_id', 'currency_field_id', 'rate_field_id',
])
const DEFINITION_KEYS = new Set(['id', 'name', 'type', 'label'])
const INACTIVE_SETTINGS = new Set([
  'disabled', 'hide_field_name', 'generates_uuid', 'generates_auto_increment_id',
  'auto_increment_prefix', 'auto_increment_min_digits',
  'secret_input', 'option_scores_enabled', 'suggest_past_answers',
  'date_range', 'multiple', 'allow_other', 'without_dropdown', 'file_upload',
])
const EMPTY_VALUES = [undefined, null, '', false]
const BOOLEAN_SETTINGS = [
  'required', 'hidden', 'with_time', 'use_toggle_switch', 'multi_lines',
  'disable_past_dates', 'disable_future_dates', 'time_only',
  'use_simple_text_input', 'show_char_limit', 'allow_creation',
]

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function fieldCount(properties) {
  return properties.reduce((count, field) => (
    field?.type?.startsWith('nf-') ? count : count + repeaterPlanFieldCount(field)
  ), 0)
}

function isEmpty(value) {
  return EMPTY_VALUES.includes(value)
    || (Array.isArray(value) && value.length === 0)
    || (value && typeof value === 'object' && Object.keys(value).length === 0)
}

function attribute(text, key) {
  return text.match(new RegExp(`\\b${key}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2] ?? null
}

function referencesInText(text) {
  if (typeof text !== 'string') return []
  const references = extractFormulaReferences(text).map(id => ({ id, syntax: 'formula' }))
  for (const match of text.matchAll(/<[^>]*\bmention-field-id\s*=\s*["'][^>]+>/gi)) {
    const id = attribute(match[0], 'mention-field-id')
    if (id) references.push({ id, syntax: 'mention', scope: 'form' })
  }
  return references
}

/**
 * The resolver for bare child formula ids is sibling-first. A same-id field in
 * another item list must not be mistaken for a consumer of the moving field.
 */
function collectReferences(value, visit, path = [], seen = new Set()) {
  if (typeof value === 'string') {
    for (const reference of referencesInText(value)) visit({ ...reference, path })
    if (FIELD_REFERENCE_KEYS.has(path.at(-1))) visit({ id: value, path, syntax: 'field' })
    return
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return
  seen.add(value)
  if (value.property_meta?.id) {
    visit({
      id: value.property_meta.id,
      scope: value.property_meta.scope ?? 'form',
      repeaterId: value.property_meta.repeater_id,
      syntax: 'condition',
      path: [...path, 'property_meta'],
    })
  }
  if (value.field_ref?.id) {
    visit({
      id: value.field_ref.id,
      scope: value.field_ref.scope,
      repeaterId: value.field_ref.repeater_id,
      syntax: 'condition',
      path: [...path, 'field_ref'],
    })
  }
  for (const [key, child] of Object.entries(value)) {
    if (['property_meta', 'field_ref'].includes(key) || DEFINITION_KEYS.has(key)) continue
    collectReferences(child, visit, [...path, key], seen)
  }
}

function blocker(code, details = {}) {
  return { code, ...details }
}

function fieldBlocker(code, field, details = {}) {
  return blocker(code, { name: field?.name || '', fieldId: field?.id, ...details })
}

function configuredSettingBlockers(source) {
  const blockers = []
  for (const key of BOOLEAN_SETTINGS) {
    if (!isEmpty(source[key]) && ![true, false, 0, 1, '0', '1'].includes(source[key])) {
      blockers.push(fieldBlocker('setting', source, { setting: key }))
    }
  }
  for (const key of ['max_char_limit', 'min_value', 'max_value', 'decimal_places']) {
    const value = source[key]
    if (!isEmpty(value) && ((typeof value !== 'string' && typeof value !== 'number')
      || !Number.isFinite(Number(value))
      || (['max_char_limit', 'decimal_places'].includes(key)
        && (!Number.isInteger(Number(value)) || Number(value) < 0)))) {
      blockers.push(fieldBlocker('setting', source, { setting: key }))
    }
  }
  if (!isEmpty(source.min_value) && !isEmpty(source.max_value)
    && Number(source.min_value) > Number(source.max_value)) {
    blockers.push(fieldBlocker('setting', source, { setting: 'min_value' }))
  }
  for (const [key, value] of Object.entries(source)) {
    if (CHILD_KEYS.has(key)) continue
    if (INACTIVE_SETTINGS.has(key) && (isEmpty(value) || value === 0 || value === '0')) continue
    if (isEmpty(value)) continue
    blockers.push(fieldBlocker('setting', source, { setting: key }))
  }
  if (repeaterFlag(source.hidden) && repeaterFlag(source.required)) blockers.push(fieldBlocker('hidden_required', source))
  if (source.type === 'computed' && !isEmpty(source.prefill)) {
    blockers.push(fieldBlocker('setting', source, { setting: 'prefill' }))
  }
  if (source.type === 'computed' && repeaterFlag(source.required)) {
    blockers.push(fieldBlocker('setting', source, { setting: 'required' }))
  }
  if (source.type !== 'select' && (!isEmpty(source.select) || repeaterFlag(source.allow_creation))) {
    blockers.push(fieldBlocker('setting', source, { setting: 'select_options' }))
  }
  // The schema can retain these legacy keys, but the item input does not render
  // their top-level behavior. Retention alone is not a lossless move.
  for (const key of ['multi_lines', 'use_toggle_switch']) {
    if (repeaterFlag(source[key])) blockers.push(fieldBlocker('setting', source, { setting: key }))
  }
  if (!repeaterFlag(source.hidden) && source.prefill !== undefined && source.prefill !== null
    && source.prefill !== '' && source.prefill !== false) {
    blockers.push(fieldBlocker('setting', source, { setting: 'prefill' }))
  }
  if (source.width && source.width !== 'full') {
    blockers.push(fieldBlocker('setting', source, { setting: 'width' }))
  }
  if (source.type === 'select') {
    const options = Array.isArray(source.select?.options) ? source.select.options : []
    if (!isRecord(source.select) || !options.length
      || options.some(option => !isRecord(option) || typeof option.name !== 'string' || !option.name.trim())) {
      blockers.push(fieldBlocker('choices', source))
    }
    for (const [key, value] of Object.entries(isRecord(source.select) ? source.select : {})) {
      if (key !== 'options' && !isEmpty(value)) {
        blockers.push(fieldBlocker('setting', source, { setting: `select.${key}` }))
      }
    }
    for (const option of options) {
      if (!isRecord(option)) continue
      for (const [key, value] of Object.entries(option)) {
        if (!['id', 'name', 'image'].includes(key) && !isEmpty(value)) {
          blockers.push(fieldBlocker('setting', source, { setting: `select.${key}` }))
        }
      }
    }
  }
  return blockers
}

function consumerCode(path) {
  if (path.includes('formula') || path.some(key => ['from_field', 'to_field', 'date_field'].includes(key))) return 'formula'
  if (path.includes('logic') || path.includes('show_when') || path.includes('validation')) return 'condition'
  return 'consumer'
}

function scanFieldConsumers(properties, source, target) {
  const blockers = []
  for (const property of properties) {
    if (property.id === source.id) continue
    const { repeater, ...topLevel } = property
    collectReferences(topLevel, (reference) => {
      if (String(reference.id) !== source.id) return
      blockers.push(fieldBlocker(consumerCode(reference.path), property))
    })
    if (property.type !== 'repeater') continue
    const children = repeater?.fields || []
    const hasSibling = children.some(child => child.id === source.id)
    for (const child of children) {
      collectReferences(child, (reference) => {
        if (String(reference.id) !== source.id) return
        if (reference.scope === 'item') return
        if (!reference.scope && hasSibling) return
        // A formula already evaluated per-item can keep its bare token: after
        // the move that token reads the new sibling in the same item.
        if (property.id === target.id && !hasSibling) {
          if (reference.syntax === 'formula' && reference.path.at(-1) === 'formula') return
          if (reference.syntax === 'field' && ['from_field', 'to_field', 'date_field'].includes(reference.path.at(-1))) return
          if (reference.syntax === 'condition' && reference.scope === 'form'
            && reference.path.includes('show_when')) return
        }
        blockers.push(fieldBlocker(consumerCode(reference.path), child, { repeaterId: property.id }))
      })
    }
  }
  return blockers
}

function scanFormConsumers(form, source) {
  const blockers = []
  for (const [key, value] of Object.entries(form)) {
    if (['properties', 'removed_properties', 'integrations', 'workspace'].includes(key)) continue
    if (key === 'custom_code' && typeof value === 'string' && value.includes(source.id)) {
      blockers.push(blocker('form_setting', { setting: key, name: form.title || '', location: 'settings' }))
    }
    if (key === 'computed_variables' && Array.isArray(value)) {
      for (const variable of value) {
        collectReferences(variable, (reference) => {
          if (String(reference.id) === source.id) {
            blockers.push(blocker('formula', { name: variable.name || '', setting: key, location: 'settings' }))
          }
        })
      }
      continue
    }
    collectReferences(value, (reference) => {
      if (String(reference.id) === source.id) {
        blockers.push(blocker('form_setting', { setting: key, name: form.title || '', location: 'settings' }))
      }
    }, [key])
  }
  return blockers
}

function scanIntegrationConsumers(integrations, source) {
  const blockers = []
  for (const integration of integrations) {
    // Paused connections keep their mappings and can resume later.
    let data = integration.data || {}
    if (['google_sheets', 'google_sheets_v2'].includes(integration.integration_id)) {
      // Exported column identities are history, not user-authored scalar mappings.
      data = Object.fromEntries(Object.entries(data)
        .filter(([key]) => !['columns', 'column_ownership', 'columns_signature'].includes(key)))
    }
    let used = false
    // Delivery payloads, receipts and migration evidence are not live configuration.
    collectReferences({ data, logic: integration.logic }, (reference) => {
      if (String(reference.id) === source.id) used = true
    })
    function hasMappedIdentity(value, depth = 0) {
      if (depth > 32) return true
      if (typeof value === 'string') return value === source.id
      return value && typeof value === 'object'
        && Object.entries(value).some(([key, child]) => (
          key === source.id || hasMappedIdentity(child, depth + 1)
        ))
    }
    if (used || hasMappedIdentity(data)) {
      blockers.push(blocker('integration', {
        name: integration.name || integration.integration_id || '',
        integrationId: integration.id,
        integrationType: integration.integration_id,
        location: 'integrations',
      }))
    }
  }
  return blockers
}

function sourceReferenceBlockers(source, properties, target) {
  const blockers = []
  const siblingIds = new Set(repeaterChildFields(target).map(field => field.id))
  const topFields = new Map(properties.map(field => [field.id, field]))
  collectReferences(source, (reference) => {
    const id = String(reference.id)
    const referred = topFields.get(id)
    if (reference.syntax === 'mention' || reference.path.includes('prefill')) {
      blockers.push(fieldBlocker('setting', source, { setting: reference.path[0] }))
      return
    }
    const isScopedCondition = reference.syntax === 'condition' && reference.scope === 'form'
    if (id === source.id || (!isScopedCondition && siblingIds.has(id)) || !referred
      || !isRepeaterConditionSource(referred)) {
      blockers.push(fieldBlocker('reference', source, {
        referenceName: referred?.name || repeaterChildFields(target).find(field => field.id === id)?.name || '',
      }))
    }
  })
  if (source.type === 'computed' && source.formula != null
    && (typeof source.formula !== 'string' || [...source.formula].length > MAX_FORMULA_LENGTH)) {
    blockers.push(fieldBlocker('setting', source, { setting: 'formula' }))
  }
  return blockers
}

function moveChildDefinition(source, properties) {
  const child = clonedeep(source)
  // Browser defaults belong only to top-level fields, never repeated entries.
  delete child.remember_on_device
  if (!isEmpty(child.logic)) {
    // This one legacy form-level rule is exactly a positive "show when".
    // Other actions need an inverse, an aggregate or different required-state
    // semantics; none can be guessed as a side effect of moving a field.
    if (!repeaterFlag(child.hidden) || child.logic.actions?.length !== 1
      || child.logic.actions[0] !== 'show-block'
      || Object.keys(child.logic).some(key => !['conditions', 'actions'].includes(key))) {
      return { child, blockers: [fieldBlocker('setting', source, { setting: 'logic' })] }
    }
    let unsupportedValue = false
    const conditions = mapRepeaterConditionReferences(child.logic.conditions, reference => {
      if (!reference?.id) return reference
      const field = properties.find(field => field.id === reference.id)
      return { id: reference.id, type: field?.type ?? reference.type, scope: 'form' }
    })
    function convertValues(node, depth = 0) {
      if (!node || typeof node !== 'object' || depth > MAX_CONDITION_DEPTH) return
      if (Array.isArray(node.children)) {
        node.children.forEach(child => convertValues(child, depth + 1))
        return
      }
      const value = node.value?.value
      if (typeof value !== 'string' || !value.includes('mention-field-id')) return
      const spans = value.match(/<span\b[^>]*\bmention-field-id\s*=\s*["'][\s\S]*?<\/span>/gi) || []
      const id = spans.length === 1 ? attribute(spans[0], 'mention-field-id') : null
      const referred = properties.find(field => field.id === id)
      if (!id || !isRepeaterConditionSource(referred)
        || value.replace(spans[0], '').replace(/<[^>]*>/g, '').trim()) {
        unsupportedValue = true
        return
      }
      node.value.value = { field_ref: { id, type: referred.type, scope: 'form' } }
    }
    convertValues(conditions)
    if (unsupportedValue) return { child, blockers: [fieldBlocker('setting', source, { setting: 'logic' })] }
    child.show_when = { version: REPEATER_CONDITION_VERSION, conditions }
    child.hidden = false
    delete child.logic
  }
  return { child, blockers: [] }
}

function remapTargetChild(child, source, target) {
  if (!child.show_when) return child
  return {
    ...child,
    show_when: {
      ...child.show_when,
      conditions: mapRepeaterConditionReferences(child.show_when.conditions, reference => (
        reference?.scope === 'form' && reference.id === source.id
          ? { ...reference, scope: 'item', repeater_id: target.id }
          : reference
      )),
    },
  }
}

function uniqueBlockers(blockers) {
  const seen = new Set()
  return blockers.filter((entry) => {
    const key = JSON.stringify(entry)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function targetInspectorDefinition(target) {
  // Opening FieldOptions materializes these same defaults. Include them in the
  // move itself so mounting the selected inspector cannot create a second undo.
  const defaults = Object.fromEntries(Object.entries(blocksTypes.repeater.default_values)
    .filter(([key]) => !Object.hasOwn(target, key))
    .map(([key, value]) => [key, clonedeep(value)]))
  return {
    ...defaults,
    ...target,
    width: target.width ?? 'full',
    ai_locked: target.ai_locked ?? false,
  }
}

export function isCancelledFieldDrag(event) {
  const native = event?.originalEvent
  return ['pointercancel', 'touchcancel'].includes(native?.type)
    || (native?.type === 'dragend' && native.dataTransfer?.dropEffect === 'none')
}

export function shouldIgnoreTopLevelDragUpdate(event) {
  if (isCancelledFieldDrag(event)) return true
  const native = event?.originalEvent
  if (!native) return false
  // Sortable restores staging DOM before this callback; hit-testing coordinates
  // now could mistake an ordinary reorder for the nested target that moved.
  return Boolean(native.target?.closest?.('[data-repeater-move-region]'))
}

/**
 * Pure preflight. Nothing is removed, normalized, archived or selected here.
 * A saved form must have an integration inventory; failure to fetch it is not
 * evidence that no notification or accounting mapping consumes the field.
 */
export function prepareFieldMoveToRepeater(form, fieldId, repeaterId, options = {}) {
  form = typeof form?.data === 'function' ? form.data() : form
  const properties = Array.isArray(form?.properties) ? form.properties : []
  const source = properties.find(field => field?.id === fieldId)
  const target = properties.find(field => field?.id === repeaterId && field.type === 'repeater')
  if (!source || !target || source === target) return { ok: false, blockers: [blocker('missing')] }
  if (!REPEATER_ALLOWED_CHILD_TYPES.includes(source.type)) {
    return { ok: false, blockers: [fieldBlocker('type', source)] }
  }

  const blockers = []
  const children = repeaterChildFields(target)
  const archivedChildren = Array.isArray(target.repeater?.removed_fields) ? target.repeater.removed_fields : []
  if (!properties.every(field => isRecord(field) && typeof field.type === 'string'
      && typeof field.id === 'string' && field.id.trim()
      && (field.type !== 'repeater' || (
        isRecord(field.repeater) && Array.isArray(field.repeater.fields)
        && field.repeater.fields.every(isRecord)
      )))
    || !Array.isArray(target.repeater?.fields)
    || target.repeater.fields.length !== children.length
    || children.some(child => !REPEATER_ALLOWED_CHILD_TYPES.includes(child.type)
      || typeof child.id !== 'string' || !child.id.trim()
      || typeof child.name !== 'string' || !child.name.trim())
    || (!isEmpty(target.repeater.removed_fields) && !Array.isArray(target.repeater.removed_fields))) {
    return { ok: false, blockers: [fieldBlocker('structure', target)] }
  }
  if (children.length >= REPEATER_MAX_CHILD_FIELDS) {
    blockers.push(fieldBlocker('capacity', target, { max: REPEATER_MAX_CHILD_FIELDS }))
  }
  if (typeof source.id !== 'string' || !source.id.trim() || source.id === REPEATER_ENTRY_INDEX_KEY
    || ['__proto__', 'constructor', 'prototype'].includes(source.id)
    || properties.filter(field => field?.id === source.id).length !== 1
    || properties.filter(field => field?.id === target.id).length !== 1
    || [...children, ...archivedChildren].some(field => field?.id === source.id)) {
    blockers.push(fieldBlocker('collision', target))
  }
  if (new Set(children.map(field => field.id)).size !== children.length
    || typeof source.name !== 'string' || !source.name.trim()
    || (target.max_entries != null && (
      !Number.isInteger(Number(target.max_entries))
      || Number(target.max_entries) < 1 || Number(target.max_entries) > REPEATER_ENTRIES_CEILING
    ))
    || (target.min_entries != null && (
      !Number.isInteger(Number(target.min_entries))
      || Number(target.min_entries) < 0
      || Number(target.min_entries) > Number(target.max_entries ?? REPEATER_DEFAULT_MAX_ENTRIES)
    ))) {
    blockers.push(fieldBlocker('structure', target))
  }

  const definition = moveChildDefinition(source, properties)
  blockers.push(...definition.blockers)
  blockers.push(...configuredSettingBlockers(definition.child))
  blockers.push(...sourceReferenceBlockers(definition.child, properties, target))
  blockers.push(...scanFieldConsumers(properties, source, target))
  blockers.push(...scanFormConsumers(form, source))
  const integrations = Object.hasOwn(options, 'integrations') ? options.integrations : form?.integrations
  if ((form?.id && !Array.isArray(integrations))
    || (integrations != null && (!Array.isArray(integrations)
      || integrations.some(integration => !isRecord(integration)
        || (!isEmpty(integration.data) && !isRecord(integration.data) && !Array.isArray(integration.data)))))) {
    blockers.push(blocker('dependencies'))
  } else blockers.push(...scanIntegrationConsumers(integrations || [], source))

  if (blockers.length) return { ok: false, blockers: uniqueBlockers(blockers) }

  const child = definition.child
  // Only inert top-level defaults are omitted. Every configured capability was
  // checked above, not silently passed through the normal child sanitizer.
  for (const key of Object.keys(child)) if (!CHILD_KEYS.has(key)) delete child[key]
  const nextProperties = properties
    .filter(field => field.id !== source.id)
    .map(field => field.id === target.id
      ? {
          ...targetInspectorDefinition(field),
          repeater: {
            ...field.repeater,
            version: REPEATER_CONTRACT_VERSION,
            fields: [...children.map(child => remapTargetChild(child, source, target)), child],
          },
        }
      : field)
  const beforeComputed = countComputedFields(properties)
  const afterComputed = countComputedFields(nextProperties)
  if (fieldCount(nextProperties) !== fieldCount(properties)
    || afterComputed !== beforeComputed
    || (afterComputed > MAX_COMPUTED_FIELDS && afterComputed > beforeComputed)) {
    return { ok: false, blockers: [blocker('quota')] }
  }
  const oldErrors = new Set(validateRepeaterDependencies(properties).map(error => JSON.stringify(error)))
  const dependencyErrors = validateRepeaterDependencies(nextProperties)
    .filter(error => error.fieldId === target.id || !oldErrors.has(JSON.stringify(error)))
    .map(error => blocker('reference', {
      name: error.fieldName || '',
      fieldId: error.childId,
      repeaterId: error.fieldId,
      referenceName: '',
    }))
  if (dependencyErrors.length) return { ok: false, blockers: uniqueBlockers(dependencyErrors) }
  return {
    ok: true,
    properties: nextProperties,
    fieldId: source.id,
    repeaterId: target.id,
    fieldName: source.name,
    repeaterName: target.name,
    blockers: [],
  }
}

export function repeaterMoveMessage(t, issue) {
  if (!issue) return ''
  const settingKey = `editor.field_options.repeater.move_setting_names.${issue.setting}`
  const setting = issue.setting ? t(settingKey) : ''
  const integration = integrationsList[issue.integrationType]
  const name = integration && issue.name === issue.integrationType
    ? (integration.name_key ? t(integration.name_key) : integration.name)
    : issue.name
  return t(`editor.field_options.repeater.move_blocked_${issue.code}`, {
    ...issue,
    name,
    setting: setting === settingKey ? t('editor.field_options.repeater.move_setting_other') : setting,
  })
}
