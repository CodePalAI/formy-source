<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Computed\ComputedFieldResolver;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class FormLogicConditionChecker
{
    /**
     * The editor nests groups two or three deep in practice. Ten leaves room
     * for anything a person would actually build while keeping a hand-written
     * or imported definition from recursing the stack to death -- this runs on
     * every public form render, so that failure is visible to respondents.
     */
    public const MAX_CONDITION_DEPTH = 10;

    /**
     * Total conditions allowed on a single field's logic. Each one is
     * re-evaluated on every keystroke in the browser and on every submission
     * here, so the ceiling is about keeping the form responsive as much as it
     * is about abuse.
     */
    public const MAX_CONDITION_COUNT = 100;

    private static ?array $conditionMapping = null;

    private ?array $computedValues = null;

    public function __construct(private ?array $conditions, private ?array $formData)
    {
    }

    public static function conditionsMet(?array $conditions, array $formData): bool
    {
        return (new self($conditions, $formData))->conditionsAreMet($conditions, $formData);
    }

    /**
     * Formy patch: does this tree hold at least one enforceable condition?
     *
     * The editor writes a condition the moment a field is picked, before the
     * author has typed a value — `ColumnCondition.vue` emits
     * `{operator, property_meta}` with no `value` key at all. Such a rule is
     * half-configured, not "false": enforcing it made a saved-but-unfinished
     * validation rule reject every submission, and reading the absent key threw
     * an `ErrorException` that surfaced as the opaque `custom_logic_error`.
     *
     * Callers that need "no rule at all" semantics (`CustomFieldValidationRule`)
     * check this first and skip evaluation entirely.
     *
     * Keep in sync with `needsInput()` in
     * `client/components/open/forms/components/form-logic-components/ColumnCondition.vue`
     * and `hasCompleteConditions()` in
     * `client/lib/forms/FormLogicConditionChecker.js`.
     */
    public static function hasCompleteConditions(?array $conditions): bool
    {
        return self::conditionIsComplete($conditions);
    }

    private static function conditionIsComplete($node, int $depth = 0): bool
    {
        if (!is_array($node) || $node === []) {
            return false;
        }

        if ($depth > self::MAX_CONDITION_DEPTH) {
            return false;
        }

        if (isset($node['operatorIdentifier'])) {
            $children = $node['children'] ?? [];
            if (!is_array($children)) {
                return false;
            }

            foreach ($children as $child) {
                if (self::conditionIsComplete($child, $depth + 1)) {
                    return true;
                }
            }

            return false;
        }

        $condition = $node['value'] ?? null;
        if (!is_array($condition)) {
            return false;
        }

        $fieldId = $condition['property_meta']['id'] ?? null;
        $type = $condition['property_meta']['type'] ?? null;
        $operator = $condition['operator'] ?? null;

        if (!is_string($fieldId) || $fieldId === '' || !is_string($type) || !is_string($operator) || $operator === '') {
            return false;
        }

        if (!self::operatorNeedsValue($type, $operator)) {
            return true;
        }

        $value = $condition['value'] ?? null;

        // Only an absent or null value means "nobody finished writing this".
        // An empty string is a value the author can mean — `equals ""`
        // compares, matching the isset() semantics the field-reference guard
        // reads — so treating it as unfinished would stop enforcing a rule
        // that was in fact finished. Mirrors the JS checker.
        return $value !== null;
    }

    /**
     * Mirrors the editor's `needsInput`: an operator needs a value unless it
     * carries no type information at all, or its only value is the implicit
     * `true` / `{}` the editor fills in automatically (`is_empty`, `past_week`,
     * `does_not_exist_in_submissions`, …).
     *
     * An operator missing from the mapping keeps the legacy behaviour — it is
     * treated as complete and evaluated — so unmapped legacy operators such as
     * checkbox `equals` keep working.
     */
    private static function operatorNeedsValue(string $type, string $operator): bool
    {
        $mapping = self::conditionMapping();
        $comparator = $mapping[$type]['comparators'][$operator] ?? null;

        if (!is_array($comparator)) {
            return false;
        }

        $format = $comparator['format'] ?? null;
        $expectedType = $comparator['expected_type'] ?? null;

        if ($format === null && $expectedType === null) {
            return false;
        }

        $formatType = is_array($format) ? ($format['type'] ?? null) : null;
        $formatValues = is_array($format) ? ($format['values'] ?? null) : null;

        if ($expectedType === 'boolean' && $formatType === 'enum' && is_array($formatValues) && count($formatValues) === 1) {
            return false;
        }

        if ($expectedType === 'object' && $formatType === 'empty' && $formatValues === '{}') {
            return false;
        }

        return true;
    }

    /**
     * `config('opnform.condition_mapping')` is the same `open_filters.json`
     * payload, but this class also runs under plain PHPUnit unit tests where no
     * container is booted — hence the file fallback.
     */
    public static function conditionMapping(): array
    {
        if (self::$conditionMapping !== null) {
            return self::$conditionMapping;
        }

        $mapping = null;

        try {
            if (app()->bound('config')) {
                $mapping = config('opnform.condition_mapping');
            }
        } catch (\Throwable) {
            $mapping = null;
        }

        if (!is_array($mapping)) {
            $path = __DIR__ . '/../../../resources/data/open_filters.json';
            $mapping = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;
        }

        if (!is_array($mapping) || $mapping === []) {
            return [];
        }

        return self::$conditionMapping = $mapping;
    }

    /**
     * Check conditions with computed variable support
     *
     * @param  array|null  $computedValues  Already resolved for these answers;
     *                                      resolved from them when null.
     */
    public static function conditionsMetWithForm(?array $conditions, array $formData, ?Form $form, ?array $computedValues = null): bool
    {
        $checker = new self($conditions, $formData);

        if ($computedValues !== null) {
            $checker->computedValues = $computedValues;
        } elseif ($form) {
            $checker->computedValues = app(ComputedFieldResolver::class)->resolveForForm($form, $formData);
        }

        return $checker->conditionsAreMet($conditions, $formData);
    }

    /**
     * Set computed variable values
     */
    public function setComputedValues(array $values): self
    {
        $this->computedValues = $values;
        return $this;
    }

    /**
     * Get value for a field or computed variable
     */
    private function getValue(string $fieldId)
    {
        // First check form data
        if (isset($this->formData[$fieldId])) {
            return $this->formData[$fieldId];
        }

        // Then check computed variables
        if ($this->computedValues !== null && isset($this->computedValues[$fieldId])) {
            return $this->computedValues[$fieldId];
        }

        return null;
    }

    /**
     * Resolve mention references in a condition value.
     * Single mention with no surrounding text returns the raw field value (preserving type).
     * Mixed content or multiple mentions resolves to a plain-text string.
     */
    private function resolveConditionValue($value)
    {
        if (!is_string($value) || !str_contains($value, 'mention-field-id')) {
            return $value;
        }

        preg_match_all('/mention-field-id="([^"]+)"/', $value, $matches);
        $mentionCount = count($matches[1] ?? []);

        if ($mentionCount === 1) {
            $withoutSpan = preg_replace('/<span[^>]*mention[^>]*>.*?<\/span>/s', '', $value);

            if (trim($withoutSpan) === '') {
                $fieldId = $matches[1][0];
                $resolvedValue = $this->getValue($fieldId);

                if ($resolvedValue !== null) {
                    return $resolvedValue;
                }

                if (preg_match('/mention-fallback="([^"]*)"/', $value, $fb) && $fb[1] !== '') {
                    return $fb[1];
                }

                return null;
            }
        }

        $data = collect($this->formData)
            ->map(fn ($val, $id) => ['id' => $id, 'value' => $val])
            ->values()
            ->toArray();

        $parser = new \App\Open\MentionParser($value, $data, $this->computedValues ?? []);

        return $parser->parseAsText();
    }

    private function conditionsAreMet(?array $conditions, array $formData, int $depth = 0): bool
    {
        if (!$conditions) {
            return false;
        }

        // Nothing built in the editor comes close to this; a tree deeper than
        // it arrived through the API or an import. Recursing into it overflows
        // the stack, and this runs on every public form render, so one crafted
        // definition would take the form down for real respondents. Refusing
        // to evaluate means the logic simply does not fire.
        if ($depth > self::MAX_CONDITION_DEPTH) {
            return false;
        }

        if (isset($conditions['operatorIdentifier'])) {
            $groupOperator = $conditions['operatorIdentifier'];
            if ($groupOperator !== 'and' && $groupOperator !== 'or') {
                throw new \Exception('Unexcepted operatorIdentifier:' . $groupOperator);
            }

            // Half-configured children are dropped rather than evaluated: an
            // unfinished rule is not a rule, so it must not decide the group.
            $children = $conditions['children'] ?? [];
            $children = is_array($children)
                ? array_filter($children, fn ($child) => self::conditionIsComplete($child, $depth + 1))
                : [];

            if ($children === []) {
                return false;
            }

            if ($groupOperator === 'and') {
                foreach ($children as $childrenCondition) {
                    if (!$this->conditionsAreMet($childrenCondition, $formData, $depth + 1)) {
                        return false;
                    }
                }

                return true;
            }

            foreach ($children as $childrenCondition) {
                if ($this->conditionsAreMet($childrenCondition, $formData, $depth + 1)) {
                    return true;
                }
            }

            return false;
        }

        // Single condition
        if (!self::conditionIsComplete($conditions)) {
            return false;
        }

        $fieldId = $conditions['value']['property_meta']['id'] ?? null;
        $value = $fieldId ? $this->getValue($fieldId) : null;

        $condition = $conditions['value'];
        if (isset($condition['value'])) {
            $condition['value'] = $this->resolveConditionValue($condition['value']);
        }

        return $this->propertyConditionMet($condition, $value);
    }

    private function propertyConditionMet(array $propertyCondition, $value): bool
    {
        $type = $propertyCondition['property_meta']['type'] ?? null;
        $fieldId = $propertyCondition['property_meta']['id'] ?? '';

        if ($type === 'computed') {
            return $this->numberConditionMet($propertyCondition, $value);
        }

        switch ($type) {
            case 'text':
            case 'rich_text':
            case 'url':
            case 'email':
            case 'phone_number':
            case 'barcode':
                return $this->textConditionMet($propertyCondition, $value);
            case 'number':
            case 'computed':
            case 'rating':
            case 'scale':
            case 'slider':
                return $this->numberConditionMet($propertyCondition, $value);
            case 'checkbox':
                return $this->checkboxConditionMet($propertyCondition, $value);
            case 'select':
                return $this->selectConditionMet($propertyCondition, $value);
            case 'date':
                return $this->dateConditionMet($propertyCondition, $value);
            case 'multi_select':
                return $this->multiSelectConditionMet($propertyCondition, $value);
            case 'files':
                return $this->filesConditionMet($propertyCondition, $value);
            case 'matrix':
                return $this->matrixConditionMet($propertyCondition, $value);
            case 'payment':
                return $this->paymentConditionMet($propertyCondition, $value);
        }

        return false;
    }

    private function checkEquals($condition, $fieldValue): bool
    {
        if (!isset($condition['value'])) {
            return false;
        }
        // For numeric values, convert to numbers before comparison
        if (
            $this->areValidNumbers($condition, $fieldValue) &&
            is_numeric($condition['value']) &&
            is_numeric($fieldValue)
        ) {
            return (float) $condition['value'] === (float) $fieldValue;
        }

        return $condition['value'] === $fieldValue;
    }

    private function checkContains($condition, $fieldValue): bool
    {
        if (!isset($condition['value'])) {
            return false;
        }
        if (is_array($fieldValue)) {
            return in_array($condition['value'], $fieldValue);
        }
        if (!is_string($fieldValue)) {
            return false;
        }
        if (!is_string($condition['value'])) {
            return false;
        }
        return \Illuminate\Support\Str::contains($fieldValue, $condition['value']);
    }

    private function checkMatrixContains($condition, $fieldValue): bool
    {
        if (!isset($condition['value'])) {
            return false;
        }
        if (!is_array($fieldValue)) {
            return false;
        }

        foreach ($condition['value'] as $key => $value) {
            // Skip rows that don't exist in the field value
            if (!array_key_exists($key, $fieldValue)) {
                continue;
            }
            // If any row matches, return true (contains semantics)
            if ($condition['value'][$key] == $fieldValue[$key]) {
                return true;
            }
        }
        return false;
    }

    private function checkMatrixEquals($condition, $fieldValue): bool
    {
        if (!isset($condition['value'])) {
            return false;
        }
        if (!is_array($fieldValue)) {
            return false;
        }
        foreach ($condition['value'] as $key => $value) {
            // Check if the key exists in the field value before comparing
            if (!array_key_exists($key, $fieldValue)) {
                return false;
            }
            if ($condition['value'][$key] !== $fieldValue[$key]) {
                return false;
            }
        }
        return true;
    }

    private function checkListContains($condition, $fieldValue): bool
    {
        if (is_null($fieldValue)) {
            return false;
        }

        if (!is_array($fieldValue)) {
            return $this->checkEquals($condition, $fieldValue);
        }

        if (!isset($condition['value'])) {
            return false;
        }
        if (is_array($condition['value'])) {
            return count(array_intersect($condition['value'], $fieldValue)) === count($condition['value']);
        } else {
            return in_array($condition['value'], $fieldValue);
        }
    }

    private function checkStartsWith($condition, $fieldValue): bool
    {
        if (!isset($condition['value'])) {
            return false;
        }
        if (!is_string($fieldValue) || !is_string($condition['value'])) {
            return false;
        }
        return str_starts_with($fieldValue, $condition['value']);
    }

    private function checkEndsWith($condition, $fieldValue): bool
    {
        if (!isset($condition['value'])) {
            return false;
        }
        if (!is_string($fieldValue) || !is_string($condition['value'])) {
            return false;
        }
        return str_ends_with($fieldValue, $condition['value']);
    }

    private function checkIsEmpty($condition, $fieldValue): bool
    {
        if (is_array($fieldValue)) {
            return count($fieldValue) === 0;
        }

        return $fieldValue == '' || $fieldValue == null || !$fieldValue;
    }

    /**
     * Helper function to check if values are valid for numeric comparison
     */
    private function areValidNumbers($condition, $fieldValue): bool
    {
        return isset($condition['value']) &&
            $fieldValue !== null &&
            $fieldValue !== '' &&
            is_numeric($condition['value']) &&
            is_numeric($fieldValue);
    }

    private function checkGreaterThan($condition, $fieldValue): bool
    {
        if (!$this->areValidNumbers($condition, $fieldValue)) {
            return false;
        }
        return (float) $fieldValue > (float) $condition['value'];
    }

    private function checkGreaterThanEqual($condition, $fieldValue): bool
    {
        if (!$this->areValidNumbers($condition, $fieldValue)) {
            return false;
        }
        return (float) $fieldValue >= (float) $condition['value'];
    }

    private function checkLessThan($condition, $fieldValue): bool
    {
        if (!$this->areValidNumbers($condition, $fieldValue)) {
            return false;
        }
        return (float) $fieldValue < (float) $condition['value'];
    }

    private function checkLessThanEqual($condition, $fieldValue): bool
    {
        if (!$this->areValidNumbers($condition, $fieldValue)) {
            return false;
        }
        return (float) $fieldValue <= (float) $condition['value'];
    }

    private function checkBefore($condition, $fieldValue): bool
    {
        $target = $condition['value'] ?? null;

        return $target && $fieldValue && $fieldValue < $target;
    }

    private function checkAfter($condition, $fieldValue): bool
    {
        $target = $condition['value'] ?? null;

        return $target && $fieldValue && $fieldValue > $target;
    }

    private function checkOnOrBefore($condition, $fieldValue): bool
    {
        $target = $condition['value'] ?? null;

        return $target && $fieldValue && $fieldValue <= $target;
    }

    private function checkOnOrAfter($condition, $fieldValue): bool
    {
        $target = $condition['value'] ?? null;

        return $target && $fieldValue && $fieldValue >= $target;
    }

    /**
     * The calendar day a date answer names, and "today", both on the
     * respondent's clock.
     *
     * DateInput sends local midnight with the respondent's offset
     * (`2026-10-17T00:00:00+03:00`). Read through `strtotime()` and `date()`
     * that instant landed on the server's UTC clock, where it is the day
     * before, so every relative operator was a day out for an Israeli
     * respondent: the browser, on its own clock, hid a block this side then
     * required. The leading `Y-m-d` is the day the respondent picked, and
     * `now()` in the answer's own offset is their today. An answer without an
     * offset is a bare calendar day on the application clock.
     *
     * Anything that does not start with a day matches none of these operators,
     * as in the browser: a time-only answer, or a date range, which is a list
     * and used to reach `strtotime()` and throw a TypeError on submit.
     *
     * Mirrors `answerDay()` in client/lib/forms/FormLogicConditionChecker.js.
     *
     * @return array{0: string, 1: \Carbon\CarbonInterface}|null the answer's Y-m-d and the respondent's now
     */
    private function answerDay($fieldValue): ?array
    {
        if (!is_string($fieldValue) || preg_match('/^\d{4}-\d{2}-\d{2}/', $fieldValue) !== 1) {
            return null;
        }

        try {
            $answer = Carbon::parse($fieldValue);
        } catch (\Throwable) {
            return null;
        }

        return [substr($fieldValue, 0, 10), now($answer->getTimezone())];
    }

    /**
     * Whether the answer's day falls between two days counted from the
     * respondent's today, inclusive. A null bound is open.
     *
     * @param  (callable(\Carbon\CarbonInterface): \Carbon\CarbonInterface)|null  $from
     * @param  (callable(\Carbon\CarbonInterface): \Carbon\CarbonInterface)|null  $to
     */
    private function answerDayBetween($fieldValue, ?callable $from, ?callable $to): bool
    {
        $answer = $this->answerDay($fieldValue);
        if ($answer === null) {
            return false;
        }
        [$day, $today] = $answer;

        return ($from === null || $day >= $from($today->copy())->toDateString())
            && ($to === null || $day <= $to($today->copy())->toDateString());
    }

    /**
     * The X of the `*_x_days` operators: a whole number of days, zero allowed.
     * `!$value` used to reject "0", which the browser evaluates as today.
     */
    private function dayCount($condition): ?int
    {
        $value = $condition['value'] ?? null;
        if (!is_numeric($value) || (int) $value < 0) {
            return null;
        }

        return (int) $value;
    }

    private function checkPastWeek($condition, $fieldValue): bool
    {
        return $this->answerDayBetween($fieldValue, fn ($today) => $today->subDays(7), fn ($today) => $today);
    }

    private function checkPastMonth($condition, $fieldValue): bool
    {
        return $this->answerDayBetween($fieldValue, fn ($today) => $today->subMonths(1), fn ($today) => $today);
    }

    private function checkPastYear($condition, $fieldValue): bool
    {
        return $this->answerDayBetween($fieldValue, fn ($today) => $today->subYears(1), fn ($today) => $today);
    }

    private function checkNextWeek($condition, $fieldValue): bool
    {
        return $this->answerDayBetween($fieldValue, fn ($today) => $today, fn ($today) => $today->addDays(7));
    }

    private function checkNextMonth($condition, $fieldValue): bool
    {
        return $this->answerDayBetween($fieldValue, fn ($today) => $today, fn ($today) => $today->addMonths(1));
    }

    private function checkNextYear($condition, $fieldValue): bool
    {
        return $this->answerDayBetween($fieldValue, fn ($today) => $today, fn ($today) => $today->addYears(1));
    }

    private function checkAtLeastXDaysAgo($condition, $fieldValue): bool
    {
        $days = $this->dayCount($condition);

        // On or before the day X days before today.
        return $days !== null
            && $this->answerDayBetween($fieldValue, null, fn ($today) => $today->subDays($days));
    }

    private function checkAtLeastXDaysFromNow($condition, $fieldValue): bool
    {
        $days = $this->dayCount($condition);

        // On or after the day X days after today.
        return $days !== null
            && $this->answerDayBetween($fieldValue, fn ($today) => $today->addDays($days), null);
    }

    private function checkWithinPastXDays($condition, $fieldValue): bool
    {
        $days = $this->dayCount($condition);

        // From X days ago through today, inclusive.
        return $days !== null
            && $this->answerDayBetween($fieldValue, fn ($today) => $today->subDays($days), fn ($today) => $today);
    }

    private function checkWithinNextXDays($condition, $fieldValue): bool
    {
        $days = $this->dayCount($condition);

        // From today through X days from now, inclusive.
        return $days !== null
            && $this->answerDayBetween($fieldValue, fn ($today) => $today, fn ($today) => $today->addDays($days));
    }

    private function checkLength($condition, $fieldValue, $operator = '==='): bool
    {
        // Characters, not bytes: the browser evaluates the same condition with
        // `String.prototype.length`, so a byte-oriented count here makes client
        // and server disagree about Hebrew input ("שלום" is 4 characters and 8
        // bytes). Same reasoning as the `u` modifier on matchesRegex().
        if (!$fieldValue || !is_string($fieldValue) || mb_strlen($fieldValue) === 0) {
            return false;
        }
        if (!isset($condition['value']) || !is_numeric($condition['value'])) {
            return false;
        }
        switch ($operator) {
            case '===':
                return mb_strlen($fieldValue) === (int) $condition['value'];
            case '!==':
                return mb_strlen($fieldValue) !== (int) $condition['value'];
            case '>':
                return mb_strlen($fieldValue) > (int) $condition['value'];
            case '>=':
                return mb_strlen($fieldValue) >= (int) $condition['value'];
            case '<':
                return mb_strlen($fieldValue) < (int) $condition['value'];
            case '<=':
                return mb_strlen($fieldValue) <= (int) $condition['value'];
        }

        return false;
    }

    private function checkExistsInSubmissions($condition, $fieldValue): bool
    {
        if (!$fieldValue || !isset($condition['property_meta']['id'])) {
            return false;
        }

        $formId = $this->formData['form']['id'] ?? null;
        if (!$formId) {
            return false;
        }

        $fieldId = $condition['property_meta']['id'];

        // Validate field ID format to prevent SQL injection
        // Field IDs should only contain alphanumeric characters, underscores, and hyphens
        if (!preg_match('/^[a-zA-Z0-9_-]+$/', $fieldId)) {
            return false;
        }

        $dbConnection = DB::connection()->getDriverName();

        $query = FormSubmission::where('form_id', $formId)
            ->where('status', '!=', FormSubmission::STATUS_PARTIAL);

        // The response being edited still holds its own earlier answer, so
        // counting it failed every edit under a "not already submitted" rule
        // on the very value it was keeping — the owner could not correct a
        // typo in a name without first changing the email.
        $replacedSubmissionId = $this->formData['form']['replaced_submission_id'] ?? null;
        if ($replacedSubmissionId !== null) {
            $query->whereKeyNot($replacedSubmissionId);
        }

        // SQLite does not support row-level locking for this query path.
        if ($dbConnection !== 'sqlite') {
            $query->lockForUpdate();
        }

        if ($dbConnection === 'mysql') {
            // MySQL: Use fully parameterized JSON path query
            // JSON_EXTRACT with CONCAT for safe field ID handling
            if (is_array($fieldValue)) {
                // For array values (multi_select, matrix)
                $query->whereRaw(
                    "JSON_CONTAINS(JSON_EXTRACT(data, CONCAT('\$.\"', ?, '\"')), ?)",
                    [$fieldId, json_encode($fieldValue)]
                );
            } else {
                // For scalar values
                $query->whereRaw(
                    "JSON_UNQUOTE(JSON_EXTRACT(data, CONCAT('\$.\"', ?, '\"'))) = ?",
                    [$fieldId, $fieldValue]
                );
            }
        } elseif ($dbConnection === 'pgsql') {
            // PostgreSQL: Use parameterized queries with -> operator
            if (is_array($fieldValue)) {
                // For array values (multi_select, matrix)
                $query->whereRaw("data->? @> ?::jsonb", [
                    $fieldId,
                    json_encode($fieldValue)
                ]);
            } else {
                // For scalar values
                $query->whereRaw("data->? = ?::jsonb", [$fieldId, json_encode($fieldValue)]);
            }
        } elseif ($dbConnection === 'sqlite') {
            // SQLite JSON1: compare extracted JSON values from submissions.
            $jsonPath = '$."' . $fieldId . '"';

            if (is_array($fieldValue)) {
                $query->whereRaw("json_extract(data, ?) = json(?)", [
                    $jsonPath,
                    json_encode($fieldValue),
                ]);
            } else {
                $query->whereRaw("json_extract(data, ?) = ?", [$jsonPath, $fieldValue]);
            }
        } else {
            return false;
        }

        return $query->exists();
    }

    private function textConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'equals':
                return $this->checkEquals($propertyCondition, $value);
            case 'does_not_equal':
                return !$this->checkEquals($propertyCondition, $value);
            case 'contains':
                return $this->checkContains($propertyCondition, $value);
            case 'does_not_contain':
                return !$this->checkContains($propertyCondition, $value);
            case 'starts_with':
                return $this->checkStartsWith($propertyCondition, $value);
            case 'ends_with':
                return $this->checkEndsWith($propertyCondition, $value);
            case 'is_empty':
                return $this->checkIsEmpty($propertyCondition, $value);
            case 'is_not_empty':
                return !$this->checkIsEmpty($propertyCondition, $value);
            case 'content_length_equals':
                return $this->checkLength($propertyCondition, $value, '===');
            case 'content_length_does_not_equal':
                return $this->checkLength($propertyCondition, $value, '!==');
            case 'content_length_greater_than':
                return $this->checkLength($propertyCondition, $value, '>');
            case 'content_length_greater_than_or_equal_to':
                return $this->checkLength($propertyCondition, $value, '>=');
            case 'content_length_less_than':
                return $this->checkLength($propertyCondition, $value, '<');
            case 'content_length_less_than_or_equal_to':
                return $this->checkLength($propertyCondition, $value, '<=');
            case 'matches_regex':
                if (!is_string($propertyCondition['value'] ?? null) || !is_string($value)) {
                    return false;
                }
                return $this->matchesRegex($propertyCondition['value'], $value) === true;
            case 'does_not_match_regex':
                if (!is_string($propertyCondition['value'] ?? null) || !is_string($value)) {
                    return true;
                }
                return $this->matchesRegex($propertyCondition['value'], $value) !== true;
            case 'exists_in_submissions':
                return $this->checkExistsInSubmissions($propertyCondition, $value);
            case 'does_not_exist_in_submissions':
                return !$this->checkExistsInSubmissions($propertyCondition, $value);
        }

        return false;
    }

    /**
     * Delegates to FormRegex so the pattern a form owner typed is compiled the
     * same way here and in LogicPropertyValidator, which validates it at
     * authoring time. The two drifting apart means a pattern the builder
     * accepts can silently never match a submission.
     */
    private function matchesRegex(string $pattern, string $value): ?bool
    {
        return FormRegex::matches($pattern, $value);
    }

    private function numberConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'equals':
                return $this->checkEquals($propertyCondition, $value);
            case 'does_not_equal':
                return !$this->checkEquals($propertyCondition, $value);
            case 'greater_than':
                return $this->checkGreaterThan($propertyCondition, $value);
            case 'less_than':
                return $this->checkLessThan($propertyCondition, $value);
            case 'greater_than_or_equal_to':
                return $this->checkGreaterThanEqual($propertyCondition, $value);
            case 'less_than_or_equal_to':
                return $this->checkLessThanEqual($propertyCondition, $value);
            case 'is_empty':
                return $this->checkIsEmpty($propertyCondition, $value);
            case 'is_not_empty':
                return !$this->checkIsEmpty($propertyCondition, $value);
            case 'content_length_equals':
                return $this->checkLength($propertyCondition, $value, '===');
            case 'content_length_does_not_equal':
                return $this->checkLength($propertyCondition, $value, '!==');
            case 'content_length_greater_than':
                return $this->checkLength($propertyCondition, $value, '>');
            case 'content_length_greater_than_or_equal_to':
                return $this->checkLength($propertyCondition, $value, '>=');
            case 'content_length_less_than':
                return $this->checkLength($propertyCondition, $value, '<');
            case 'content_length_less_than_or_equal_to':
                return $this->checkLength($propertyCondition, $value, '<=');
            case 'exists_in_submissions':
                return $this->checkExistsInSubmissions($propertyCondition, $value);
            case 'does_not_exist_in_submissions':
                return !$this->checkExistsInSubmissions($propertyCondition, $value);
        }

        return false;
    }

    private function checkboxConditionMet(array $propertyCondition, $value): bool
    {
        // Treat null or missing values as false
        if ($value === null || !isset($value)) {
            $value = false;
        }

        switch ($propertyCondition['operator']) {
            case 'is_checked':
                return $value === true;
            case 'is_not_checked':
                return $value === false;
                // Legacy operators
            case 'equals':
                return $value === true;
            case 'does_not_equal':
                return $value === false;
        }

        return false;
    }

    private function selectConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'equals':
                return $this->checkEquals($propertyCondition, $value);
            case 'does_not_equal':
                return !$this->checkEquals($propertyCondition, $value);
            case 'is_empty':
                return $this->checkIsEmpty($propertyCondition, $value);
            case 'is_not_empty':
                return !$this->checkIsEmpty($propertyCondition, $value);
            case 'exists_in_submissions':
                return $this->checkExistsInSubmissions($propertyCondition, $value);
            case 'does_not_exist_in_submissions':
                return !$this->checkExistsInSubmissions($propertyCondition, $value);
        }

        return false;
    }

    private function dateConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'equals':
                return $this->checkEquals($propertyCondition, $value);
            case 'before':
                return $this->checkBefore($propertyCondition, $value);
            case 'after':
                return $this->checkAfter($propertyCondition, $value);
            case 'on_or_before':
                return $this->checkOnOrBefore($propertyCondition, $value);
            case 'on_or_after':
                return $this->checkOnOrAfter($propertyCondition, $value);
            case 'at_least_x_days_ago':
                return $this->checkAtLeastXDaysAgo($propertyCondition, $value);
            case 'at_least_x_days_from_now':
                return $this->checkAtLeastXDaysFromNow($propertyCondition, $value);
            case 'within_past_x_days':
                return $this->checkWithinPastXDays($propertyCondition, $value);
            case 'within_next_x_days':
                return $this->checkWithinNextXDays($propertyCondition, $value);
            case 'is_empty':
                return $this->checkIsEmpty($propertyCondition, $value);
            case 'is_not_empty':
                return !$this->checkIsEmpty($propertyCondition, $value);
            case 'matches_regex':
            case 'does_not_match_regex':
                return $this->textConditionMet($propertyCondition, $value);
            case 'past_week':
                return $this->checkPastWeek($propertyCondition, $value);
            case 'past_month':
                return $this->checkPastMonth($propertyCondition, $value);
            case 'past_year':
                return $this->checkPastYear($propertyCondition, $value);
            case 'next_week':
                return $this->checkNextWeek($propertyCondition, $value);
            case 'next_month':
                return $this->checkNextMonth($propertyCondition, $value);
            case 'next_year':
                return $this->checkNextYear($propertyCondition, $value);
            case 'exists_in_submissions':
                return $this->checkExistsInSubmissions($propertyCondition, $value);
            case 'does_not_exist_in_submissions':
                return !$this->checkExistsInSubmissions($propertyCondition, $value);
        }

        return false;
    }

    private function multiSelectConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'contains':
                return $this->checkListContains($propertyCondition, $value);
            case 'does_not_contain':
                return !$this->checkListContains($propertyCondition, $value);
            case 'is_empty':
                return $this->checkIsEmpty($propertyCondition, $value);
            case 'is_not_empty':
                return !$this->checkIsEmpty($propertyCondition, $value);
            case 'exists_in_submissions':
                return $this->checkExistsInSubmissions($propertyCondition, $value);
            case 'does_not_exist_in_submissions':
                return !$this->checkExistsInSubmissions($propertyCondition, $value);
        }

        return false;
    }

    private function filesConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'is_empty':
                return $this->checkIsEmpty($propertyCondition, $value);
            case 'is_not_empty':
                return !$this->checkIsEmpty($propertyCondition, $value);
        }

        return false;
    }

    private function matrixConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'equals':
                return $this->checkMatrixEquals($propertyCondition, $value);
            case 'does_not_equal':
                return !$this->checkMatrixEquals($propertyCondition, $value);
            case 'contains':
                return $this->checkMatrixContains($propertyCondition, $value);
            case 'does_not_contain':
                return !$this->checkMatrixContains($propertyCondition, $value);
            case 'exists_in_submissions':
                return $this->checkExistsInSubmissions($propertyCondition, $value);
            case 'does_not_exist_in_submissions':
                return !$this->checkExistsInSubmissions($propertyCondition, $value);
        }

        return false;
    }

    private function paymentConditionMet(array $propertyCondition, $value): bool
    {
        switch ($propertyCondition['operator']) {
            case 'paid':
                return $this->checkPaid($propertyCondition, $value);
            case 'not_paid':
                return !$this->checkPaid($propertyCondition, $value);
        }

        return false;
    }

    private function checkPaid($propertyCondition, $value): bool
    {
        return ($value) ? str_starts_with($value, 'pi_') : false;
    }
}
