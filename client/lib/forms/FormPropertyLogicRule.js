import OpenFilters from "../../data/open_filters.json"
import { SET_VALUE_TARGET_TYPES, literalFitsChoices, setValueDefinition } from "./logicValues.js"

/**
 * Actions that need more than their own name to mean anything.
 *
 * Most are complete as verbs — "hide this block" says everything. A skip has
 * to say where to and a written value has to say what, so each carries a
 * companion key on the rule itself rather than becoming an object inside
 * `actions`: every consumer on both sides of the wire reads that array with
 * `includes()`, and widening it to hold objects would mean touching all of
 * them for no gain.
 */
export const ACTION_PAYLOAD_KEYS = {
  "skip-to-page": "skipTo",
  "set-value": "setValue",
}

const LAYOUT_BLOCKS = [
  "nf-text",
  "nf-code",
  "nf-page-break",
  "nf-divider",
  "nf-image",
  "nf-video",
  "nf-audio",
]

class FormPropertyLogicRule {
  property = null
  logic = null
  isConditionCorrect = true
  isActionCorrect = true
  ACTIONS_VALUES = [
    "show-block",
    "hide-block",
    "make-it-optional",
    "require-answer",
    "enable-block",
    "disable-block",
    "skip-to-page",
    "set-value",
  ]
  CONDITION_MAPPING = OpenFilters

  constructor(property) {
    this.property = property || {}
    this.logic = this.property.logic ? this.property.logic : null
  }

  isValid() {
    if (this.logic && this.logic["conditions"]) {
      this.checkConditions(this.logic["conditions"])
      this.checkActions(
        this.logic && this.logic["actions"] ? this.logic["actions"] : null,
      )
    }

    return this.isConditionCorrect && this.isActionCorrect
  }

  checkConditions(conditions) {
    if (conditions && conditions["operatorIdentifier"]) {
      if (
        conditions["operatorIdentifier"] !== "and" &&
        conditions["operatorIdentifier"] !== "or"
      ) {
        this.isConditionCorrect = false
        return
      }

      if (
        conditions["operatorIdentifier"]["children"] !== undefined ||
        !Array.isArray(conditions["children"])
      ) {
        this.isConditionCorrect = false
        return
      }

      conditions["children"].forEach((childrenCondition) => {
        this.checkConditions(childrenCondition)
      })
    } else if (conditions && conditions["identifier"]) {
      this.checkBaseCondition(conditions)
    }
  }

  checkBaseCondition(condition) {
    // Every access below used `=== undefined` guards, which pass straight
    // through `null`. A half-built condition — a rule row added before a field
    // is picked — carries `value: null`, so `condition.value.property_meta`
    // threw `Cannot read properties of null`. That throw happens inside the
    // editor's save payload preparation, so the form could never be saved
    // again: every autosave, every manual save and every publish re-threw on
    // the same block. Treat anything that is not a usable object as an invalid
    // condition, which is what the caller already knows how to recover from.
    const value = condition && typeof condition === "object" ? condition["value"] : null
    if (!value || typeof value !== "object") {
      this.isConditionCorrect = false
      return
    }

    const propertyMeta = value["property_meta"]
    if (
      !propertyMeta ||
      typeof propertyMeta !== "object" ||
      propertyMeta["type"] === undefined ||
      propertyMeta["type"] === null ||
      value["operator"] === undefined ||
      value["operator"] === null
    ) {
      this.isConditionCorrect = false
      return
    }

    const typeField = propertyMeta["type"]
    const operator = value["operator"]

    const comparators = this.CONDITION_MAPPING[typeField]?.["comparators"]
    if (comparators === undefined || comparators === null || comparators[operator] === undefined) {
      this.isConditionCorrect = false
      return
    }

    // Check if operator needs a value based on comparator definition
    const comparatorDef = comparators[operator]
    const needsValue =
      comparatorDef !== null &&
      typeof comparatorDef === "object" &&
      Object.keys(comparatorDef).length > 0

    if (needsValue && value["value"] === undefined) {
      this.isConditionCorrect = false
      return
    }

    // Only check value type if comparator expects one
    if (needsValue) {
      const type = comparatorDef["expected_type"]
      const conditionValue = value["value"]

      if (Array.isArray(type)) {
        let foundCorrectType = false
        type.forEach((subtype) => {
          if (this.valueHasCorrectType(subtype, conditionValue)) {
            foundCorrectType = true
          }
        })
        if (!foundCorrectType) {
          this.isConditionCorrect = false
        }
      } else {
        if (!this.valueHasCorrectType(type, conditionValue)) {
          this.isConditionCorrect = false
        }
      }
    }
  }

  valueHasCorrectType(type, value) {
    if (typeof value === 'string' && value.includes('mention-field-id')) {
      return true
    }
    if (
      (type === "string" && typeof value !== "string") ||
      (type === "boolean" && typeof value !== "boolean") ||
      (type === "number" && typeof value !== "number") ||
      (type === "object" && !(Array.isArray(value) || typeof value === 'object'))
    ) {
      return false
    }
    return true
  }

  checkActions(actions) {
    if (!Array.isArray(actions) || actions.length === 0) {
      this.isActionCorrect = false
      return
    }

    const type = this.property["type"]
    const isLayoutBlock = LAYOUT_BLOCKS.indexOf(type) > -1

    actions.forEach((val) => {
      if (this.ACTIONS_VALUES.indexOf(val) === -1) {
        this.isActionCorrect = false
        return
      }

      if (val === "set-value") {
        // Writing a value is about the field's *content*, so unlike every
        // action below it the field's own hidden/required/disabled state has
        // no bearing on whether it is allowed — a hidden field carrying a tag
        // is the single most common reason to want this at all. What it does
        // need is somewhere to put the value and something to put there.
        const definition = setValueDefinition(this.property)
        if (SET_VALUE_TARGET_TYPES.indexOf(type) === -1 || !definition) {
          this.isActionCorrect = false
          return
        }

        // A choice field accepts only its own options. The editor cannot
        // author a mismatch — it offers those options as a dropdown — but
        // copying a finished rule onto a second choice field can, and the
        // value then lands in a field the respondent cannot edit on a form
        // that will not send. Refusing the rule is the only place this can be
        // caught before a respondent meets it.
        if (definition.source === "literal" && !literalFitsChoices(this.property, definition.value)) {
          this.isActionCorrect = false
        }
        return
      }

      if (val === "skip-to-page") {
        // A page break is the only block that *is* a branch point, and a skip
        // with no destination is exactly the half-built rule the editor must
        // refuse to save: it would read as configured and do nothing.
        if (type !== "nf-page-break" || !this.logic || !this.logic["skipTo"]) {
          this.isActionCorrect = false
        }
        return
      }

      if (
        (isLayoutBlock && ["hide-block", "show-block"].indexOf(val) === -1) ||
        (this.property["hidden"] !== undefined &&
          this.property["hidden"] &&
          ["show-block", "require-answer"].indexOf(val) === -1) ||
        (this.property["required"] !== undefined &&
          this.property["required"] &&
          ["make-it-optional", "hide-block", "disable-block"].indexOf(val) ===
            -1) ||
        (this.property["disabled"] !== undefined &&
          this.property["disabled"] &&
          ["enable-block", "require-answer", "make-it-optional"].indexOf(
            val,
          ) === -1)
      ) {
        this.isActionCorrect = false
      }
    })
  }
}

export default FormPropertyLogicRule

