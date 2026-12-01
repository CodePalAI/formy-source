import { default as _isEqual } from "lodash/isEqual"
import { operatorNeedsValue } from "./conditionValueRequirements.js"
import { isFullyNumeric } from "./phpNumeric.js"

/**
 * Mirrors FormLogicConditionChecker::MAX_CONDITION_DEPTH in
 * `api/app/Service/Forms/FormLogicConditionChecker.php`. The two must agree:
 * a tree one side evaluates and the other refuses shows a field here and
 * rejects the answer there.
 */
export const MAX_CONDITION_DEPTH = 10

const mentionSpanRegex = /<span\b(?=[^>]*\bmention\b)[^>]*>.*?<\/span>/gis

/**
 * Formy patch: does this tree hold at least one enforceable condition?
 *
 * The editor writes a condition row the moment a field is picked, before the
 * author has chosen an operator or typed a value. Such a rule is
 * half-configured, not "false" — enforcing it made a saved-but-unfinished rule
 * reject every submission.
 *
 * Keep in sync with `FormLogicConditionChecker::hasCompleteConditions()` in
 * `api/app/Service/Forms/FormLogicConditionChecker.php`.
 */
export function hasCompleteConditions(node, depth = 0) {
  if (!node || typeof node !== "object") return false
  if (depth > MAX_CONDITION_DEPTH) return false

  if (node.operatorIdentifier !== undefined) {
    const children = Array.isArray(node.children) ? node.children : []
    return children.some((child) => hasCompleteConditions(child, depth + 1))
  }

  const condition = node.value
  if (!condition || typeof condition !== "object") return false

  const fieldId = condition.property_meta?.id
  const type = condition.property_meta?.type
  const operator = condition.operator
  if (!fieldId || !type || !operator) return false

  if (!operatorNeedsValue(type, operator)) return true

  // Only an absent or null value means "nobody finished writing this". An
  // empty string is a value the author can mean — `equals ""` compares, the
  // same `isset()` semantics the field-reference guard reads — so treating it
  // as unfinished would silently stop enforcing a rule that was finished.
  return condition.value !== undefined && condition.value !== null
}

/**
 * Editor-only counterpart: does *any* row in this tree still lack what it needs?
 *
 * `hasCompleteConditions` answers "is anything enforceable here", which is what
 * the runtime cares about. The editor needs the opposite question — a rule with
 * one finished and one unfinished row still runs, but the unfinished row is
 * dropped, and the author deserves to know that before a respondent finds out.
 *
 * Deliberately has no PHP mirror: the server never needs this answered.
 */
export function hasIncompleteConditions(node, depth = 0) {
  if (!node || typeof node !== "object") return false
  if (depth > MAX_CONDITION_DEPTH) return false

  if (node.operatorIdentifier !== undefined) {
    const children = Array.isArray(node.children) ? node.children : []
    return children.some((child) => hasIncompleteConditions(child, depth + 1))
  }

  return !hasCompleteConditions(node, depth)
}

function getAttributeValue(html, attribute) {
  const match = html.match(new RegExp(`${attribute}=(["'])(.*?)\\1`, 'i'))
  return match?.[2] ?? null
}

function getMentionText(fieldValue, fallback = '') {
  if (fieldValue !== undefined && fieldValue !== null) {
    return Array.isArray(fieldValue) ? fieldValue.join(', ') : String(fieldValue)
  }
  return fallback || ''
}

function stripHtml(value) {
  return value.replace(/<[^>]+>/g, '').trim()
}

function resolveConditionValue(value, formData) {
  if (typeof value !== 'string' || !value.includes('mention-field-id')) {
    return value
  }

  const mentions = [...value.matchAll(mentionSpanRegex)].map(match => match[0])
  if (mentions.length === 0) return value

  if (mentions.length === 1) {
    const mention = mentions[0]
    const fieldId = getAttributeValue(mention, 'mention-field-id')
    const fallback = getAttributeValue(mention, 'mention-fallback')
    const remainingText = stripHtml(value.replace(mentionSpanRegex, ''))

    // Single mention with no surrounding text — return the raw field value to preserve type
    if (remainingText === '') {
      const resolved = formData[fieldId]
      if (resolved !== undefined && resolved !== null) return resolved
      if (fallback) return fallback
      return null
    }
  }

  // Multiple mentions or mixed content — resolve to string
  const resolvedValue = value.replace(mentionSpanRegex, mention => {
    const fieldId = getAttributeValue(mention, 'mention-field-id')
    const fallback = getAttributeValue(mention, 'mention-fallback')
    const fieldValue = formData[fieldId]
    return getMentionText(fieldValue, fallback)
  })

  return stripHtml(resolvedValue)
}

export function conditionsMet(conditions, formData, depth = 0) {
  if (conditions === undefined || conditions === null) {
    return false
  }

  // A tree deeper than this blows the JS stack, and this runs on every
  // keystroke while someone fills the form — the failure is a blank page mid
  // answer, with whatever they had typed gone. The server refuses to save
  // anything this deep, so reaching here means an older or imported
  // definition; the logic simply does not fire.
  if (depth > MAX_CONDITION_DEPTH) {
    return false
  }

  if (conditions.operatorIdentifier !== undefined) {
    if (
      conditions.operatorIdentifier !== "and" &&
      conditions.operatorIdentifier !== "or"
    ) {
      throw new Error(
        "Unexcepted operatorIdentifier:" + conditions.operatorIdentifier,
      )
    }

    // Half-configured children are dropped rather than evaluated: an unfinished
    // rule is not a rule, so it must not decide the group.
    const children = (
      Array.isArray(conditions.children) ? conditions.children : []
    ).filter((child) => hasCompleteConditions(child, depth + 1))
    if (children.length === 0) return false

    if (conditions.operatorIdentifier === "and") {
      return children.every((child) => conditionsMet(child, formData, depth + 1))
    }

    return children.some((child) => conditionsMet(child, formData, depth + 1))
  }

  // Single condition
  if (!hasCompleteConditions(conditions)) return false

  const condition = conditions.value

  const resolvedCondition = { ...condition }
  if (resolvedCondition.value !== undefined && resolvedCondition.value !== null) {
    resolvedCondition.value = resolveConditionValue(resolvedCondition.value, formData)
  }

  return propertyConditionMet(
    resolvedCondition,
    formData[condition.property_meta.id],
  )
}

function propertyConditionMet(propertyCondition, value) {
  if (!propertyCondition) {
    return false
  }
  switch (propertyCondition.property_meta.type) {
    case "text":
    case "rich_text":
    case "url":
    case "email":
    case "phone_number":
    case "barcode":
      return textConditionMet(propertyCondition, value)
    case "number":
    case "rating":
    case "scale":
    case "slider":
      return numberConditionMet(propertyCondition, value)
    case "checkbox":
      return checkboxConditionMet(propertyCondition, value)
    case "select":
      return selectConditionMet(propertyCondition, value)
    case "date":
      return dateConditionMet(propertyCondition, value)
    case "multi_select":
      return multiSelectConditionMet(propertyCondition, value)
    case "files":
      return filesConditionMet(propertyCondition, value)
    case "matrix":
      return matrixConditionMet(propertyCondition, value)
    case "payment":
      return paymentConditionMet(propertyCondition, value)
    case "computed":
      return computedConditionMet(propertyCondition, value)
  }
  return false
}

function isComputedNumberCondition(propertyCondition, value) {
  const resultType = propertyCondition?.property_meta?.result_type
  if (['number', 'numeric', 'integer', 'float'].includes(resultType)) {
    return true
  }
  return typeof value === 'number'
}

function computedConditionMet(propertyCondition, value) {
  if (isComputedNumberCondition(propertyCondition, value)) {
    switch (propertyCondition.operator) {
      case "equals":
        return safeParseFloat(propertyCondition.value) !== null &&
          safeParseFloat(value) !== null &&
          parseFloat(propertyCondition.value) === parseFloat(value)
      case "does_not_equal":
        return safeParseFloat(propertyCondition.value) === null ||
          safeParseFloat(value) === null ||
          parseFloat(propertyCondition.value) !== parseFloat(value)
      default:
        return numberConditionMet(propertyCondition, value)
    }
  }

  return textConditionMet(propertyCondition, value)
}

// Helper function to safely parse numeric values
function safeParseFloat(value) {
  if (value === undefined || value === null) return null
  const parsed = parseFloat(value)
  return isNaN(parsed) ? null : parsed
}

// Helper function to check if values are valid for numeric comparison
function areValidNumbers(condition, fieldValue) {
  const conditionValue = safeParseFloat(condition.value)
  const parsedFieldValue = safeParseFloat(fieldValue)
  return conditionValue !== null && parsedFieldValue !== null
}

/**
 * `safeParseFloat` is deliberately lenient — it reads `2026` out of
 * `2026-08-01T09:30:00+03:00` and `9` out of `09:30` — which is what
 * `greater_than` on a "12 apples" style answer relies on. Equality cannot
 * afford that: it would report every two dates in the same year, and every two
 * times in the same hour, as equal. The server never did
 * (`FormLogicConditionChecker::checkEquals()` guards with `is_numeric()` on both
 * operands), so `isFullyNumeric` keeps the two engines answering the same
 * question.
 */

function checkEquals(condition, fieldValue) {
  const conditionValue = condition.value

  // Mirrors the server's `isset($condition['value'])` guard
  // (FormLogicConditionChecker::checkEquals). A field-reference condition —
  // "date A equals date B" — resolves to null whenever the referenced field
  // is unanswered (see resolveConditionValue), and without this `null === null`
  // reported two *empty* fields as equal while the server reported them as not
  // equal. That split the two engines on a form's very first render, before the
  // respondent had typed anything: the browser showed (or hid) a block the
  // server disagreed about, so a required field could be hidden client-side and
  // still rejected by AnswerFormRequest, making the form unsubmittable.
  //
  // An explicit null/undefined test rather than a falsy one, because PHP's
  // isset() is true for false, 0 and "" — a checkbox condition comparing
  // false === false must still match.
  if (conditionValue === null || conditionValue === undefined) {
    return false
  }

  // For numeric values, convert to numbers before comparison
  if (
    areValidNumbers(condition, fieldValue) &&
    isFullyNumeric(conditionValue) &&
    isFullyNumeric(fieldValue)
  ) {
    return parseFloat(conditionValue) === parseFloat(fieldValue)
  }
  return conditionValue === fieldValue
}

function checkObjectEquals(condition, fieldValue) {
  return _isEqual(condition.value, fieldValue)
}

function checkMatrixContains(condition, fieldValue)
{
  if (typeof fieldValue === "undefined" || fieldValue === null || typeof fieldValue !== "object") {
    return false
  }
  const conditionValue = condition.value
  for (const key in conditionValue) {
    if(conditionValue[key] == fieldValue[key]){
      return true
    }
  }
  return false
}

function checkContains(condition, fieldValue) {
  if (!fieldValue || typeof fieldValue !== 'string') return false
  if (typeof condition.value !== 'string') return false
  return fieldValue.includes(condition.value)
}

function checkListContains(condition, fieldValue) {
  if (fieldValue === null || fieldValue === undefined) return false

  // A multi-select answer is normally an array, but not always: a URL prefill,
  // a restored draft, or a field an author switched over from single-select all
  // deliver a bare value. The server answers that case with an equality test
  // (`FormLogicConditionChecker::checkListContains` falls through to
  // `checkEquals`), and without the same branch this asked `String.includes`
  // instead — so "Blue" matched an answer of "Blue-Green" here and did not on
  // the server, and a non-string threw `fieldValue.includes is not a function`
  // in the middle of evaluating the form's logic.
  if (!Array.isArray(fieldValue)) {
    return checkEquals(condition, fieldValue)
  }

  if (condition.value === null || condition.value === undefined) return false

  if (Array.isArray(condition.value)) {
    return condition.value.every((r) => fieldValue.includes(r))
  } else {
    return fieldValue.includes(condition.value)
  }
}

function checkStartsWith(condition, fieldValue) {
  if (typeof fieldValue !== 'string' || typeof condition.value !== 'string') return false
  return fieldValue?.startsWith(condition.value)
}

function checkendsWith(condition, fieldValue) {
  if (typeof fieldValue !== 'string' || typeof condition.value !== 'string') return false
  return fieldValue?.endsWith(condition.value)
}

function checkIsEmpty(condition, fieldValue) {
  return !fieldValue || fieldValue.length === 0
}

function checkGreaterThan(condition, fieldValue) {
  if (!areValidNumbers(condition, fieldValue)) return false
  return parseFloat(fieldValue) > parseFloat(condition.value)
}

function checkGreaterThanEqual(condition, fieldValue) {
  if (!areValidNumbers(condition, fieldValue)) return false
  return parseFloat(fieldValue) >= parseFloat(condition.value)
}

function checkLessThan(condition, fieldValue) {
  if (!areValidNumbers(condition, fieldValue)) return false
  return parseFloat(fieldValue) < parseFloat(condition.value)
}

function checkLessThanEqual(condition, fieldValue) {
  if (!areValidNumbers(condition, fieldValue)) return false
  return parseFloat(fieldValue) <= parseFloat(condition.value)
}

function checkBefore(condition, fieldValue) {
  return condition.value && fieldValue && fieldValue < condition.value
}

function checkAfter(condition, fieldValue) {
  return condition.value && fieldValue && fieldValue > condition.value
}

function checkOnOrBefore(condition, fieldValue) {
  return condition.value && fieldValue && fieldValue <= condition.value
}

function checkOnOrAfter(condition, fieldValue) {
  return condition.value && fieldValue && fieldValue >= condition.value
}

/**
 * The calendar day a date answer names, and the respondent's today, compared as
 * `YYYY-MM-DD` strings the way the server compares them.
 *
 * DateInput stores local midnight with the respondent's offset
 * (`2026-10-17T00:00:00+03:00`), so the leading `YYYY-MM-DD` is the day they
 * picked and today is the current date at that same offset. Comparing instants
 * against `new Date()` instead made the answer depend on the time of day:
 * `next_week` dropped today once the clock passed midnight, and a with-time
 * answer fell out of the last day of a range. An answer without an offset is
 * a bare calendar day, and its today is the server's application clock (UTC).
 *
 * Anything that does not start with a day matches none of these operators: a
 * time-only answer, or a date range, which is a list.
 *
 * Mirrors `answerDay()` in api/app/Service/Forms/FormLogicConditionChecker.php.
 */
const ANSWER_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}/
const ANSWER_OFFSET_PATTERN = /[T ].*?(Z|([+-])(\d{2}):?(\d{2}))$/i

function answerDay(fieldValue) {
  if (typeof fieldValue !== 'string' || !ANSWER_DAY_PATTERN.test(fieldValue)) return null
  if (Number.isNaN(new Date(fieldValue).getTime())) return null

  const offset = ANSWER_OFFSET_PATTERN.exec(fieldValue)
  const offsetMinutes = !offset || offset[1].toUpperCase() === 'Z'
    ? 0
    : (offset[2] === '-' ? -1 : 1) * (Number(offset[3]) * 60 + Number(offset[4]))
  const now = new Date(Date.now() + offsetMinutes * 60000)

  return {
    day: fieldValue.slice(0, 10),
    today: { year: now.getUTCFullYear(), month: now.getUTCMonth(), date: now.getUTCDate() },
  }
}

// Calendar arithmetic with the server's overflow: 31 March minus a month is 3 March.
function shiftedDay(today, { days = 0, months = 0, years = 0 } = {}) {
  return new Date(Date.UTC(today.year + years, today.month + months, today.date + days)).toISOString().slice(0, 10)
}

/** Whether the answer's day falls between two shifts of today, inclusive. A null bound is open. */
function answerDayBetween(fieldValue, from, to) {
  const answer = answerDay(fieldValue)
  if (answer === null) return false

  return (from === null || answer.day >= shiftedDay(answer.today, from))
    && (to === null || answer.day <= shiftedDay(answer.today, to))
}

/** The X of the `*_x_days` operators: a whole number of days, zero allowed, read as PHP reads it. */
function dayCount(condition) {
  if (!isFullyNumeric(condition.value)) return null
  const days = Math.trunc(Number(String(condition.value).trim()))
  return days < 0 ? null : days
}

function checkPastWeek(condition, fieldValue) {
  return answerDayBetween(fieldValue, { days: -7 }, {})
}

function checkPastMonth(condition, fieldValue) {
  return answerDayBetween(fieldValue, { months: -1 }, {})
}

function checkPastYear(condition, fieldValue) {
  return answerDayBetween(fieldValue, { years: -1 }, {})
}

function checkNextWeek(condition, fieldValue) {
  return answerDayBetween(fieldValue, {}, { days: 7 })
}

function checkNextMonth(condition, fieldValue) {
  return answerDayBetween(fieldValue, {}, { months: 1 })
}

function checkNextYear(condition, fieldValue) {
  return answerDayBetween(fieldValue, {}, { years: 1 })
}

function checkAtLeastXDaysAgo(condition, fieldValue) {
  const days = dayCount(condition)
  // On or before the day X days before today.
  return days !== null && answerDayBetween(fieldValue, null, { days: -days })
}

function checkAtLeastXDaysFromNow(condition, fieldValue) {
  const days = dayCount(condition)
  // On or after the day X days after today.
  return days !== null && answerDayBetween(fieldValue, { days }, null)
}

function checkWithinPastXDays(condition, fieldValue) {
  const days = dayCount(condition)
  // From X days ago through today, inclusive.
  return days !== null && answerDayBetween(fieldValue, { days: -days }, {})
}

function checkWithinNextXDays(condition, fieldValue) {
  const days = dayCount(condition)
  // From today through X days from now, inclusive.
  return days !== null && answerDayBetween(fieldValue, {}, { days })
}

function checkLength(condition, fieldValue, operator = "===") {
  if (!fieldValue || fieldValue.length === 0) return false
  switch (operator) {
    case "===":
      return fieldValue.length === parseInt(condition.value)
    case "!==":
      return fieldValue.length !== parseInt(condition.value)
    case ">":
      return fieldValue.length > parseInt(condition.value)
    case ">=":
      return fieldValue.length >= parseInt(condition.value)
    case "<":
      return fieldValue.length < parseInt(condition.value)
    case "<=":
      return fieldValue.length <= parseInt(condition.value)
  }
  return false
}

function textConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "equals":
      return checkEquals(propertyCondition, value)
    case "does_not_equal":
      return !checkEquals(propertyCondition, value)
    case "contains":
      return checkContains(propertyCondition, value)
    case "does_not_contain":
      return !checkContains(propertyCondition, value)
    case "starts_with":
      return checkStartsWith(propertyCondition, value)
    case "ends_with":
      return checkendsWith(propertyCondition, value)
    case "is_empty":
      return checkIsEmpty(propertyCondition, value)
    case "is_not_empty":
      return !checkIsEmpty(propertyCondition, value)
    case "content_length_equals":
      return checkLength(propertyCondition, value, "===")
    case "content_length_does_not_equal":
      return checkLength(propertyCondition, value, "!==")
    case "content_length_greater_than":
      return checkLength(propertyCondition, value, ">")
    case "content_length_greater_than_or_equal_to":
      return checkLength(propertyCondition, value, ">=")
    case "content_length_less_than":
      return checkLength(propertyCondition, value, "<")
    case "content_length_less_than_or_equal_to":
      return checkLength(propertyCondition, value, "<=")
    case 'matches_regex':
      try {
        if (typeof propertyCondition.value !== 'string' || typeof value !== 'string') return false
        const regex = new RegExp(propertyCondition.value)
        return regex.test(value)
      } catch {
        return false
      }
    case 'does_not_match_regex':
      try {
        if (typeof propertyCondition.value !== 'string' || typeof value !== 'string') return true
        const regex2 = new RegExp(propertyCondition.value)
        return !regex2.test(value)
      } catch {
        return true
      }
  }
  return false
}

function numberConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "equals":
      return checkEquals(propertyCondition, value)
    case "does_not_equal":
      return !checkEquals(propertyCondition, value)
    case "greater_than":
      return checkGreaterThan(propertyCondition, value)
    case "less_than":
      return checkLessThan(propertyCondition, value)
    case "greater_than_or_equal_to":
      return checkGreaterThanEqual(propertyCondition, value)
    case "less_than_or_equal_to":
      return checkLessThanEqual(propertyCondition, value)
    case "is_empty":
      return checkIsEmpty(propertyCondition, value)
    case "is_not_empty":
      return !checkIsEmpty(propertyCondition, value)
    case "content_length_equals":
      return checkLength(propertyCondition, value, "===")
    case "content_length_does_not_equal":
      return checkLength(propertyCondition, value, "!==")
    case "content_length_greater_than":
      return checkLength(propertyCondition, value, ">")
    case "content_length_greater_than_or_equal_to":
      return checkLength(propertyCondition, value, ">=")
    case "content_length_less_than":
      return checkLength(propertyCondition, value, "<")
    case "content_length_less_than_or_equal_to":
      return checkLength(propertyCondition, value, "<=")
  }
  return false
}

function checkboxConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "is_checked":
      return value === true
    case "is_not_checked":
      return value === false
    // Legacy operators
    case "equals":
      return value === true
    case "does_not_equal":
      return value === false
  }
  return false
}

function selectConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "equals":
      return checkEquals(propertyCondition, value)
    case "does_not_equal":
      return !checkEquals(propertyCondition, value)
    case "is_empty":
      return checkIsEmpty(propertyCondition, value)
    case "is_not_empty":
      return !checkIsEmpty(propertyCondition, value)
  }
  return false
}

function dateConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "equals":
      return checkEquals(propertyCondition, value)
    case "before":
      return checkBefore(propertyCondition, value)
    case "after":
      return checkAfter(propertyCondition, value)
    case "on_or_before":
      return checkOnOrBefore(propertyCondition, value)
    case "on_or_after":
      return checkOnOrAfter(propertyCondition, value)
    case 'at_least_x_days_ago':
      return checkAtLeastXDaysAgo(propertyCondition, value)
    case 'at_least_x_days_from_now':
      return checkAtLeastXDaysFromNow(propertyCondition, value)
    case 'within_past_x_days':
      return checkWithinPastXDays(propertyCondition, value)
    case 'within_next_x_days':
      return checkWithinNextXDays(propertyCondition, value)
    case "is_empty":
      return checkIsEmpty(propertyCondition, value)
    case "is_not_empty":
      return !checkIsEmpty(propertyCondition, value)
    case "matches_regex":
    case "does_not_match_regex":
      return textConditionMet(propertyCondition, value)
    case "past_week":
      return checkPastWeek(propertyCondition, value)
    case "past_month":
      return checkPastMonth(propertyCondition, value)
    case "past_year":
      return checkPastYear(propertyCondition, value)
    case "next_week":
      return checkNextWeek(propertyCondition, value)
    case "next_month":
      return checkNextMonth(propertyCondition, value)
    case "next_year":
      return checkNextYear(propertyCondition, value)
  }
  return false
}

function multiSelectConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "contains":
      return checkListContains(propertyCondition, value)
    case "does_not_contain":
      return !checkListContains(propertyCondition, value)
    case "is_empty":
      return checkIsEmpty(propertyCondition, value)
    case "is_not_empty":
      return !checkIsEmpty(propertyCondition, value)
  }
  return false
}

function filesConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "is_empty":
      return checkIsEmpty(propertyCondition, value)
    case "is_not_empty":
      return !checkIsEmpty(propertyCondition, value)
  }
  return false
}

function matrixConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "equals":
      return checkObjectEquals(propertyCondition, value)
    case "does_not_equal":
      return !checkObjectEquals(propertyCondition, value)
    case "contains":
     return checkMatrixContains(propertyCondition, value)
    case "does_not_contain":
     return !checkMatrixContains(propertyCondition, value)
  }
  return false
}

function paymentConditionMet(propertyCondition, value) {
  switch (propertyCondition.operator) {
    case "paid":
      return checkPaid(propertyCondition, value)
    case "not_paid":
      return !checkPaid(propertyCondition, value)
  }
  return false
}

function checkPaid(propertyCondition, value) {
  return (value) ? value.startsWith('pi_') : false
}
