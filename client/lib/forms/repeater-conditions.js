import conditionMapping from '../../data/open_filters.json'
import { conditionsMet, MAX_CONDITION_DEPTH } from './FormLogicConditionChecker.js'
import { operatorNeedsValue } from './conditionValueRequirements.js'
import { buildFieldReferenceValue, parseFieldReferenceId } from './conditionFieldReference.js'
import { extractFormulaReferences } from './computed/timeDifference.js'
import { isFullyNumeric } from './phpNumeric.js'
import { repeaterChildFields, repeaterFlag } from './repeater.js'

export const REPEATER_CONDITION_VERSION = 1
export const REPEATER_MAX_CONDITION_COUNT = 100
export const REPEATER_MAX_CONDITION_BYTES = 65536
export const REPEATER_MAX_DEPENDENCY_DEPTH = 16

const scalarTypes = new Set(['text', 'number', 'select', 'date', 'email', 'phone_number', 'checkbox', 'url', 'computed', 'rating', 'scale', 'slider'])
const numericTypes = new Set(['number', 'computed', 'rating', 'scale', 'slider'])
const textTypes = new Set(['text', 'select', 'email', 'phone_number', 'url'])

const dependencyMessages = Object.freeze({
  MISSING_FORMULA_REFERENCE: 'missing_formula_reference',
  UNSUPPORTED_CONDITION_VERSION: 'unsupported_condition_version',
  HIDDEN_CONDITION_CONFLICT: 'hidden_condition_conflict',
  CONDITIONS_TOO_LARGE: 'conditions_too_large',
  CONDITION_LIMIT: 'condition_limit',
  INVALID_CONDITION: 'invalid_condition',
  INVALID_CONDITION_GROUP: 'invalid_condition_group',
  INVALID_FIELD_REFERENCE: 'invalid_field_reference',
  UNSUPPORTED_OPERATOR: 'unsupported_operator',
  INVALID_COMPARISON_REFERENCE: 'invalid_comparison_reference',
  INVALID_COMPARISON_VALUE: 'invalid_comparison_value',
  CYCLIC_OR_INVALID_DEPENDENCY: 'cyclic_or_invalid_dependency',
})

/**
 * Hebrew defaults for callers that resolve dependencies without a translator —
 * field moves and computed planning, which read the error code and never show
 * this text. Inlined rather than read from the locale bundle: this module is
 * reachable from form filling, and importing he.json would pull 600+ KB of
 * copy into the respondent's chunk to serve strings nobody renders.
 */
const dependencyMessageDefaults = Object.freeze({
  unnamed_child: 'שדה בפריט',
  missing_formula_reference: 'בשדה "{name}": הנוסחה מפנה לשדה שאינו זמין. בחרו שדה קיים מהפריט הנוכחי או שדה בעל ערך יחיד מהטופס, או הסירו את ההפניה.',
  unsupported_condition_version: 'בשדה "{name}": גרסת התנאי אינה נתמכת. טענו מחדש את העורך לפני שמירת השינויים.',
  hidden_condition_conflict: 'בשדה "{name}": כדי להסתיר את השדה באופן קבוע, הסירו קודם את תנאי ההצגה. כדי להשתמש בתנאי, בטלו את ההסתרה הקבועה.',
  conditions_too_large: 'בשדה "{name}": התנאי גדול מדי. צמצמו את מספר הכללים או קצרו את ערכי ההשוואה לפני השמירה.',
  condition_limit: 'בשדה "{name}": צמצמו את התנאי: עד 100 כללים, ועד 10 קבוצות זו בתוך זו.',
  invalid_condition: 'בשדה "{name}": התנאי אינו שלם. בחרו שדה, סוג השוואה וערך להשוואה אם הוא נדרש.',
  invalid_condition_group: 'בשדה "{name}": בחרו אם כל התנאים צריכים להתקיים או שרק אחד מספיק, והוסיפו לפחות תנאי אחד.',
  invalid_field_reference: 'בשדה "{name}": בחרו שדה קיים בעל ערך יחיד מהפריט הנוכחי או מהטופס. אי אפשר להשוות לרשימת פריטים שלמה או לשדה מרשימה אחרת.',
  unsupported_operator: 'בשדה "{name}": בחרו סוג השוואה שמתאים לסוג השדה שבחרתם.',
  invalid_comparison_reference: 'בשדה "{name}": בחרו שדה אחד להשוואה מאותו סוג ערך, מהפריט הנוכחי או מהטופס. בשדות תאריך ושעה יש לבחור שדות תואמים.',
  invalid_comparison_value: 'בשדה "{name}": הזינו ערך יחיד שמתאים לסוג השדה, עד 1,000 תווים. להשוואה לשדה אחר, בחרו שדה אחד בלבד.',
  cyclic_or_invalid_dependency: 'בשדה "{name}": הסירו הפניות לשדה עצמו או תלות מעגלית. בדקו שכל השדות שבהם התנאי או החישוב תלויים קיימים, וששרשרת התלויות אינה ארוכה מ-16 שדות.',
})

function formatMessage(message, params) {
  return String(message).replace(/\{(\w+)\}/g, (_, key) => params?.[key] ?? '')
}

function localizeDependencyMessage(translate, key, params = {}) {
  if (translate) return translate(key, params)
  return formatMessage(dependencyMessageDefaults[key.split('.').pop()] ?? key, params)
}

export function repeaterFormProperties(formOrProperties) {
  return Array.isArray(formOrProperties) ? formOrProperties : (formOrProperties?.properties || [])
}

export function mapRepeaterConditionReferences(node, mapReference, depth = 0) {
  if (!node || typeof node !== 'object' || depth > MAX_CONDITION_DEPTH) return node
  if (Object.hasOwn(node, 'operatorIdentifier')) {
    return { ...node, children: Array.isArray(node.children)
      ? node.children.map(child => mapRepeaterConditionReferences(child, mapReference, depth + 1))
      : node.children }
  }
  const condition = node.value
  if (!condition || typeof condition !== 'object') return node
  return {
    ...node,
    value: {
      ...condition,
      property_meta: mapReference(condition.property_meta),
      ...(condition.value?.field_ref
        ? { value: { field_ref: mapReference(condition.value.field_ref) } }
        : {}),
    },
  }
}

export function isRepeaterConditionSource(field) {
  return typeof field?.id === 'string' && field.id !== '' && scalarTypes.has(field.type)
    && !repeaterFlag(field.date_range) && !repeaterFlag(field.multiple)
    && !repeaterFlag(field.file_upload)
}

function formulaReferences(field) {
  const formula = typeof field.formula === 'string' ? field.formula : ''
  const refs = extractFormulaReferences(formula)
  if (!formula.trim() && field.mode === 'time_difference') {
    refs.push(...[field.from_field, field.to_field].filter(Boolean))
  }
  return [...new Set(refs)]
}

function usesSubmissionGeneratedValue(field, repeater, properties, scope, seen = [], memo = new Map()) {
  if (field?.type === 'text') {
    return repeaterFlag(field.generates_uuid) || repeaterFlag(field.generates_auto_increment_id)
  }
  if (field?.type !== 'computed') return false
  const key = `${scope}:${field.id}`
  if (memo.has(key)) return memo.get(key)
  if (seen.includes(key) || seen.length > REPEATER_MAX_DEPENDENCY_DEPTH) return false
  const generated = formulaReferences(field).some(id => {
    const sibling = scope === 'item' ? repeaterChildFields(repeater).find(child => child.id === id) : null
    return usesSubmissionGeneratedValue(
      sibling || properties.find(property => property?.id === id),
      repeater, properties, sibling ? 'item' : 'form', [...seen, key], memo,
    )
  })
  memo.set(key, generated)
  return generated
}

export function repeaterReferenceKey(reference) {
  if (typeof reference?.id !== 'string' || reference.id === '') return null
  if (reference.scope === 'form') return `form:${encodeURIComponent(reference.id)}`
  if (reference.scope === 'item' && typeof reference.repeater_id === 'string' && reference.repeater_id !== '') {
    return `item:${encodeURIComponent(reference.repeater_id)}:${encodeURIComponent(reference.id)}`
  }
  return null
}

export function repeaterConditionCandidates(formOrProperties, repeater, childId = null) {
  const properties = repeaterFormProperties(formOrProperties)
  return [
    ...repeaterChildFields(repeater)
      .filter(field => field.id !== childId && isRepeaterConditionSource(field))
      .map(field => ({ field, reference: { id: field.id, type: field.type, scope: 'item', repeater_id: repeater.id } })),
    ...properties
      .filter(isRepeaterConditionSource)
      .map(field => ({ field, reference: { id: field.id, type: field.type, scope: 'form' } })),
  ].filter(({ field, reference }) => !usesSubmissionGeneratedValue(field, repeater, properties, reference.scope))
    .map(candidate => ({ ...candidate, key: repeaterReferenceKey(candidate.reference), scope: candidate.reference.scope }))
}

export function repeaterConditionEditorFields(formOrProperties, repeater, childId = null) {
  return repeaterConditionCandidates(formOrProperties, repeater, childId)
    .map(({ field, reference, key }) => ({ ...field, id: key, repeater_reference: reference }))
}

/** The existing editor can keep its flat picker and mention inputs; only its boundary changes. */
export function toRepeaterConditionEditorTree(conditions, formOrProperties, repeater) {
  const candidates = new Map(repeaterConditionCandidates(formOrProperties, repeater).map(candidate => [candidate.key, candidate]))
  return mapTree(conditions, (node) => {
    const condition = node.value || {}
    const key = repeaterReferenceKey(condition.property_meta)
    const valueReference = condition.value?.field_ref
    const candidate = valueReference ? candidates.get(repeaterReferenceKey(valueReference)) : null
    return {
      ...node,
      identifier: key ?? node.identifier,
      value: {
        ...condition,
        property_meta: { ...condition.property_meta, id: key ?? condition.property_meta?.id },
        ...(valueReference ? { value: buildFieldReferenceValue({ id: repeaterReferenceKey(valueReference), name: candidate?.field.name || '' }) } : {}),
      },
    }
  })
}

export function fromRepeaterConditionEditorTree(conditions, formOrProperties, repeater) {
  const candidates = new Map(repeaterConditionCandidates(formOrProperties, repeater).map(candidate => [candidate.key, candidate]))
  return mapTree(conditions, (node) => {
    const condition = node.value || {}
    const candidate = candidates.get(condition.property_meta?.id)
    const bareMention = typeof condition.value === 'string'
      && /^\s*<span\b[^>]*\bmention-field-id="[^"]+"[^>]*>[^<]*<\/span>\s*$/i.test(condition.value)
      && (condition.value.match(/mention-field-id\s*=/g) || []).length === 1
    const referenceId = bareMention ? parseFieldReferenceId(condition.value) : null
    const valueCandidate = referenceId ? candidates.get(referenceId) : null
    return {
      ...node,
      identifier: candidate?.reference.id ?? node.identifier,
      value: {
        ...condition,
        property_meta: candidate ? { ...candidate.reference } : condition.property_meta,
        ...(valueCandidate ? { value: { field_ref: { ...valueCandidate.reference } } } : {}),
      },
    }
  })
}

function mapTree(node, leaf, depth = 0) {
  if (!node || typeof node !== 'object' || depth > MAX_CONDITION_DEPTH) return node
  if (Object.hasOwn(node, 'operatorIdentifier')) {
    return { ...node, children: Array.isArray(node.children) ? node.children.map(child => mapTree(child, leaf, depth + 1)) : node.children }
  }
  return leaf(node)
}

/** Unbounded regexes and submission-history lookups are not per-item operations. */
export function repeaterConditionOperators(field) {
  const type = field?.type === 'computed' ? 'number' : field?.type
  return Object.entries(conditionMapping[type]?.comparators || {})
    .filter(([, comparator]) => !comparator.custom_validation_only && comparator.format?.type !== 'regex')
    .filter(([operator]) => !repeaterFlag(field?.time_only) || ['equals', 'before', 'after', 'on_or_before', 'on_or_after', 'is_empty', 'is_not_empty'].includes(operator))
    .map(([operator]) => operator)
}

function resolveReference(reference, repeater, properties) {
  if (!reference || typeof reference !== 'object' || Array.isArray(reference) || typeof reference.id !== 'string') return null
  if (Object.keys(reference).some(key => !['id', 'type', 'scope', 'repeater_id', 'result_type'].includes(key))) return null
  const fields = reference.scope === 'item' && reference.repeater_id === repeater.id
    ? repeaterChildFields(repeater)
    : (reference.scope === 'form' && reference.repeater_id == null ? properties : [])
  const field = fields.find(field => field?.id === reference.id)
  return isRepeaterConditionSource(field) && field.type === reference.type
    && !usesSubmissionGeneratedValue(field, repeater, properties, reference.scope)
    && (!Object.hasOwn(reference, 'result_type') || (field.type === 'computed' && reference.result_type === 'number')) ? field : null
}

function expectedCategory(field, operator) {
  if (operator.startsWith('content_length_') || /_x_days/.test(operator)) return 'number'
  if (numericTypes.has(field.type)) return 'number'
  if (textTypes.has(field.type)) return 'text'
  return field.type
}

function compatibleReference(source, target, operator) {
  const category = expectedCategory(source, operator)
  if (category === 'number') return numericTypes.has(target.type)
  if (category === 'text') return textTypes.has(target.type)
  if (category === 'date') return target.type === 'date' && repeaterFlag(source.time_only) === repeaterFlag(target.time_only)
  return category === target.type
}

function validLiteral(field, operator, value) {
  if (value !== null && typeof value === 'object') return false
  if (typeof value === 'string' && ([...value].length > 1000 || value.includes('mention-field-id'))) return false
  if (!operatorNeedsValue(field.type === 'computed' ? 'number' : field.type, operator)) return true
  if (value === null || value === undefined || typeof value === 'object') return false
  const category = expectedCategory(field, operator)
  if (category === 'number') return isFullyNumeric(value) && Number.isFinite(Number(value))
  if (field.type === 'select') return ['string', 'boolean', 'number'].includes(typeof value)
  if (category === 'date' || category === 'text') return typeof value === 'string'
  return typeof value === 'boolean'
}

/** A reusable, scope-aware dependency preflight for authoring and field moves. */
export function validateRepeaterDependencies(formOrProperties, translate = null) {
  const properties = repeaterFormProperties(formOrProperties)
  return properties.filter(field => field?.type === 'repeater')
    .flatMap(group => repeaterDependencyPlan(group, properties, translate).errors)
}

export function repeaterDependencyPlan(repeater, formOrProperties = [], translate = null) {
  const properties = repeaterFormProperties(formOrProperties)
  const children = repeaterChildFields(repeater)
  const childById = new Map(children.filter(field => field.id).map(field => [field.id, field]))
  const topById = new Map(properties.filter(isRepeaterConditionSource).map(field => [field.id, field]))
  const nodes = new Map()
  const errors = []
  const invalid = new Set()
  const childKey = id => repeaterReferenceKey({ id, scope: 'item', repeater_id: repeater.id })
  const rootKey = id => repeaterReferenceKey({ id, scope: 'form' })
  const addError = (field, index, code, path = 'show_when') => {
    invalid.add(childKey(field.id))
    const fallbackName = localizeDependencyMessage(translate, 'editor.field_options.repeater.dependency_errors.unnamed_child')
    const name = typeof field.name === 'string' && field.name.trim() ? field.name : fallbackName
    const messageKey = `editor.field_options.repeater.dependency_errors.${dependencyMessages[code] || dependencyMessages.INVALID_CONDITION}`
    errors.push({
      fieldId: repeater.id, childId: field.id, fieldName: field.name,
      path: `repeater.fields.${index}.${path}`, error: code,
      message: localizeDependencyMessage(translate, messageKey, { name }),
    })
  }

  function addRoot(id, depth = 0) {
    const key = rootKey(id)
    if (nodes.has(key)) return key
    const field = topById.get(id)
    nodes.set(key, [])
    if (!field || depth > REPEATER_MAX_DEPENDENCY_DEPTH) {
      invalid.add(key)
    } else if (field.type === 'computed') {
      nodes.set(key, formulaReferences(field).map(ref => addRoot(ref, depth + 1)))
    }
    return key
  }

  children.forEach((field, index) => {
    if (!field.id) return
    const key = childKey(field.id)
    const edges = []
    if (field.type === 'computed') {
      for (const id of formulaReferences(field)) {
        if (childById.has(id)) edges.push(childKey(id))
        else if (topById.has(id)) edges.push(addRoot(id))
        else addError(field, index, 'MISSING_FORMULA_REFERENCE', 'formula')
      }
    }
    const showWhen = field.show_when
    if (showWhen !== null && showWhen !== undefined) {
      if (typeof showWhen !== 'object' || Array.isArray(showWhen) || showWhen.version !== REPEATER_CONDITION_VERSION
        || Object.keys(showWhen).some(key => !['version', 'conditions'].includes(key))) {
        addError(field, index, 'UNSUPPORTED_CONDITION_VERSION')
      } else if (repeaterFlag(field.hidden)) {
        addError(field, index, 'HIDDEN_CONDITION_CONFLICT')
      } else if (new TextEncoder().encode(JSON.stringify(showWhen)).length > REPEATER_MAX_CONDITION_BYTES) {
        addError(field, index, 'CONDITIONS_TOO_LARGE')
      } else {
        let count = 0
        function inspect(node, depth = 0) {
          if (++count > REPEATER_MAX_CONDITION_COUNT || depth > MAX_CONDITION_DEPTH) {
            addError(field, index, 'CONDITION_LIMIT')
            return
          }
          if (!node || typeof node !== 'object' || Array.isArray(node)) {
            addError(field, index, 'INVALID_CONDITION')
            return
          }
          if (Object.hasOwn(node, 'operatorIdentifier')) {
            if (Object.keys(node).some(key => !['operatorIdentifier', 'children'].includes(key))
              || !['and', 'or'].includes(node.operatorIdentifier) || !Array.isArray(node.children) || !node.children.length) {
              addError(field, index, 'INVALID_CONDITION_GROUP')
              return
            }
            for (const child of node.children) {
              inspect(child, depth + 1)
              if (count > REPEATER_MAX_CONDITION_COUNT) break
            }
            return
          }
          const condition = node.value
          if (Object.keys(node).some(key => !['identifier', 'value'].includes(key))
            || !condition || typeof condition !== 'object' || Array.isArray(condition)
            || Object.keys(condition).some(key => !['property_meta', 'operator', 'value'].includes(key))) {
            addError(field, index, 'INVALID_CONDITION')
            return
          }
          const reference = condition?.property_meta
          const source = resolveReference(reference, repeater, properties)
          if (!source || (Object.hasOwn(node, 'identifier') && node.identifier !== reference.id)) {
            addError(field, index, 'INVALID_FIELD_REFERENCE')
            return
          }
          const valueReference = condition.value?.field_ref
          const references = [reference]
          if (!repeaterConditionOperators(source).includes(condition.operator)) {
            addError(field, index, 'UNSUPPORTED_OPERATOR')
          } else if (valueReference) {
            const target = resolveReference(valueReference, repeater, properties)
            if (!target || !operatorNeedsValue(source.type === 'computed' ? 'number' : source.type, condition.operator)
              || !compatibleReference(source, target, condition.operator)
              || Object.keys(condition.value).length !== 1) {
              addError(field, index, 'INVALID_COMPARISON_REFERENCE')
            }
            references.push(valueReference)
          } else if (!validLiteral(source, condition.operator, condition.value)) {
            addError(field, index, 'INVALID_COMPARISON_VALUE')
          }
          for (const ref of references) {
            if (!ref || typeof ref.id !== 'string' || ref.id === '') continue
            if (ref.scope === 'item') edges.push(childKey(ref.id))
            else edges.push(addRoot(ref.id))
          }
        }
        inspect(showWhen.conditions)
      }
    }
    nodes.set(key, edges)
  })

  const state = new Map()
  const order = []
  function visit(key, stack = []) {
    if (state.get(key) === 'visiting' || stack.length > REPEATER_MAX_DEPENDENCY_DEPTH) {
      for (const id of [...stack, key]) invalid.add(id)
      return
    }
    if (state.get(key) === 'done') return
    state.set(key, 'visiting')
    for (const dependency of nodes.get(key) || []) {
      visit(dependency, [...stack, key])
      if (invalid.has(dependency)) invalid.add(key)
    }
    state.set(key, 'done')
    order.push(key)
  }
  for (const field of children) visit(childKey(field.id))
  children.forEach((field, index) => {
    if (invalid.has(childKey(field.id)) && !errors.some(error => error.childId === field.id)) {
      addError(field, index, 'CYCLIC_OR_INVALID_DEPENDENCY', field.show_when ? 'show_when' : 'formula')
    }
  })
  const idsByKey = new Map(children.map(field => [childKey(field.id), field.id]))
  return { order: order.filter(key => idsByKey.has(key)).map(key => idsByKey.get(key)), invalidIds: children.filter(field => invalid.has(childKey(field.id))).map(field => field.id), errors }
}

/** Translate explicit references into a private flat context for the established checker. */
export function repeaterConditionsMet(showWhen, itemValues, rootValues, unavailable = new Set()) {
  if (showWhen?.version !== REPEATER_CONDITION_VERSION) return false
  const data = Object.create(null)
  data.__unavailable = false
  const tree = mapTree(showWhen.conditions, (node) => {
    const condition = node.value || {}
    const reference = condition.property_meta
    const key = repeaterReferenceKey(reference)
    const comparison = condition.value?.field_ref
    const comparisonKey = comparison && repeaterReferenceKey(comparison)
    if (!key || unavailable.has(key) || (comparison && (!comparisonKey || unavailable.has(comparisonKey)))) {
      return { identifier: '__unavailable', value: { property_meta: { id: '__unavailable', type: 'checkbox' }, operator: 'is_checked' } }
    }
    const rawValue = (reference.scope === 'item' ? itemValues : rootValues)?.[reference.id] ?? null
    // A scoped scalar 0/false is an answer. Leave legacy top-level emptiness
    // alone by adapting only this private checker context.
    data[key] = ['is_empty', 'is_not_empty'].includes(condition.operator)
      ? (rawValue === null || (typeof rawValue === 'string' && rawValue.trim() === '') ? null : true)
      : (reference.type === 'checkbox' ? repeaterFlag(rawValue) : rawValue)
    return {
      ...node,
      value: {
        ...condition,
        property_meta: { ...reference, id: key, ...(reference.type === 'computed' ? { result_type: 'number' } : {}) },
        ...(comparison ? { value: (comparison.scope === 'item' ? itemValues : rootValues)?.[comparison.id] ?? null } : {}),
      },
    }
  })
  try {
    return conditionsMet(tree, data)
  } catch {
    return false
  }
}
