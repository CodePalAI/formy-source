/**
 * Which comparators take an author-supplied value, keyed by field type.
 *
 * `data/open_filters.json` is the source of truth, but it is 27 KB and the
 * public form bundle needs nothing from it except this one question — so the
 * answer is precomputed here instead of importing the whole thing into every
 * form page. `test/unit/condition-value-requirements.test.ts` rebuilds this
 * map from `open_filters.json` and fails the build if the two ever disagree.
 *
 * A comparator takes no value when it carries no type information at all, or
 * when its only value is the implicit `true` / `{}` the editor fills in
 * automatically (`is_empty`, `past_week`, `does_not_exist_in_submissions`, …).
 */
export const VALUE_TAKING_OPERATORS = {
  email: [
    "contains",
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_contain",
    "does_not_equal",
    "does_not_match_regex",
    "ends_with",
    "equals",
    "matches_regex",
    "starts_with",
  ],
  url: [
    "contains",
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_contain",
    "does_not_equal",
    "does_not_match_regex",
    "ends_with",
    "equals",
    "matches_regex",
    "starts_with",
  ],
  phone_number: [
    "contains",
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_contain",
    "does_not_equal",
    "does_not_match_regex",
    "ends_with",
    "equals",
    "matches_regex",
    "starts_with",
  ],
  text: [
    "contains",
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_contain",
    "does_not_equal",
    "does_not_match_regex",
    "ends_with",
    "equals",
    "matches_regex",
    "starts_with",
  ],
  rich_text: [
    "contains",
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_contain",
    "does_not_equal",
    "does_not_match_regex",
    "ends_with",
    "equals",
    "matches_regex",
    "starts_with",
  ],
  matrix: [
    "contains",
    "does_not_contain",
    "does_not_equal",
    "equals",
  ],
  number: [
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_equal",
    "equals",
    "greater_than",
    "greater_than_or_equal_to",
    "less_than",
    "less_than_or_equal_to",
  ],
  computed: [
    "contains",
    "does_not_contain",
    "does_not_equal",
    "equals",
    "greater_than",
    "greater_than_or_equal_to",
    "less_than",
    "less_than_or_equal_to",
  ],
  rating: [
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_equal",
    "equals",
    "greater_than",
    "greater_than_or_equal_to",
    "less_than",
    "less_than_or_equal_to",
  ],
  scale: [
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_equal",
    "equals",
    "greater_than",
    "greater_than_or_equal_to",
    "less_than",
    "less_than_or_equal_to",
  ],
  slider: [
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_equal",
    "equals",
    "greater_than",
    "greater_than_or_equal_to",
    "less_than",
    "less_than_or_equal_to",
  ],
  checkbox: [],
  select: [
    "does_not_equal",
    "equals",
  ],
  multi_select: [
    "contains",
    "does_not_contain",
  ],
  date: [
    "after",
    "at_least_x_days_ago",
    "at_least_x_days_from_now",
    "before",
    "does_not_match_regex",
    "equals",
    "matches_regex",
    "on_or_after",
    "on_or_before",
    "within_next_x_days",
    "within_past_x_days",
  ],
  files: [],
  barcode: [
    "contains",
    "content_length_does_not_equal",
    "content_length_equals",
    "content_length_greater_than",
    "content_length_greater_than_or_equal_to",
    "content_length_less_than",
    "content_length_less_than_or_equal_to",
    "does_not_contain",
    "does_not_equal",
    "does_not_match_regex",
    "ends_with",
    "equals",
    "matches_regex",
    "starts_with",
  ],
  payment: [],
}

/**
 * An operator missing from the map keeps the legacy behaviour — treated as
 * needing no value, and therefore complete — so unmapped legacy operators such
 * as checkbox `equals` still evaluate.
 *
 * Keep in sync with `FormLogicConditionChecker::operatorNeedsValue()` in
 * `api/app/Service/Forms/FormLogicConditionChecker.php`.
 */
export function operatorNeedsValue(type, operator) {
  const operators = VALUE_TAKING_OPERATORS[type]

  return Array.isArray(operators) && operators.includes(operator)
}
