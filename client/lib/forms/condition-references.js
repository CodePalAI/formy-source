import { MAX_CONDITION_DEPTH } from './FormLogicConditionChecker.js'

/**
 * A condition tree with every reference to one field moved to another.
 *
 * A custom validation rule is usually about the field that carries it — "this
 * answer must look like a mobile number" — so when the rule is copied onto
 * another field, its references to the field it came from have to come along.
 * Copied verbatim, the new field went on checking the old field's answer and
 * never read its own. References to any other field stay where they are: a
 * rule comparing against a second field still compares against that field.
 */
export function retargetConditionField(node, fromId, toId, depth = 0) {
  if (!node || typeof node !== 'object' || depth > MAX_CONDITION_DEPTH) return node

  if (Object.hasOwn(node, 'operatorIdentifier')) {
    return {
      ...node,
      children: Array.isArray(node.children)
        ? node.children.map(child => retargetConditionField(child, fromId, toId, depth + 1))
        : node.children,
    }
  }

  const retargeted = { ...node }
  if (retargeted.identifier === fromId) retargeted.identifier = toId
  if (retargeted.value?.property_meta?.id === fromId) {
    retargeted.value = { ...retargeted.value, property_meta: { ...retargeted.value.property_meta, id: toId } }
  }

  return retargeted
}

/** A field's custom validation, copied for another field. */
export function retargetValidation(validation, fromId, toId) {
  if (!validation || typeof validation !== 'object') return validation
  const copy = { ...validation }
  if (copy.error_conditions?.conditions) {
    copy.error_conditions = {
      ...copy.error_conditions,
      conditions: retargetConditionField(copy.error_conditions.conditions, fromId, toId),
    }
  }

  return copy
}
