<?php

namespace App\Rules;

use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterCell;
use App\Service\Forms\Computed\ComputedFieldResolver;
use Brick\Math\BigDecimal;
use Brick\Math\Exception\MathException;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Contracts\Validation\ValidatorAwareRule;
use Illuminate\Support\Facades\Validator;

/**
 * Validates a respondent's answer to a repeatable field group.
 *
 * The answer is a list of entries, each an object keyed by child field id:
 *
 *   [ {"child-cat": "א", "child-amount": 100},
 *     {"child-cat": "ב", "child-amount": 200} ]
 *
 * Everything downstream trusts that shape - the row projection turns each
 * entry into a spreadsheet row, the export writer into an export row, the
 * summary into a value list. So the shape is enforced here, once, at the only
 * boundary where a respondent can supply it. An entry that arrives as a
 * string, a child key that was never configured, or a numeric child holding
 * "abc" would each surface weeks later as a wrong row in someone's accounting
 * sheet rather than as an error the respondent could still fix.
 *
 * Messages are respondent-facing and name the entry by its 1-based position,
 * because "פריט 2" is something a person filling a form can act on and
 * "entries.1.child-amount" is not.
 */
class RepeaterValidationRule implements ValidationRule, ValidatorAwareRule
{
    // Missing lists need the same contextual recovery message as empty lists.
    public bool $implicit = true;
    private ?\Illuminate\Validation\Validator $validator = null;

    public function setValidator(\Illuminate\Validation\Validator $validator): static
    {
        $this->validator = $validator;
        return $this;
    }

    public function __construct(
        private readonly array $property,
        private readonly bool $isRequired,
        private readonly array $answers = [],
        /**
         * Structure only, for autosaved drafts.
         *
         * A partial save happens while the respondent is still typing, so
         * required cells are blank by definition and allocations do not add up
         * yet - enforcing either would make autosave impossible. The shape
         * checks still apply, because the partial path persists what it
         * receives: `PublicFormController::answer()` stores `$request->all()`,
         * not `validated()`, so an unbounded or malformed list saved as a
         * draft is an unbounded or malformed list in the database.
         */
        private readonly bool $structureOnly = false,
        private readonly array $properties = [],
        /** Whether the form's payment block can take the payment ({@see NoPaymentCardNumberRule}). */
        private readonly bool $formTakesPayments = false,
    ) {
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $config = RepeaterSchema::config($this->property);
        $groupName = $this->groupName();
        $entryLabel = $config['entry_label'] ?: trans('validation.repeater.default_entry_label');

        /**
         * A minimum is a floor on a group the respondent chose to fill, not a
         * second way of saying "required". An optional group left entirely
         * empty is the respondent answering "none", and refusing that would
         * make every optional group required by accident - the default minimum
         * is one.
         */
        if ($value === null || $value === '' || $value === []) {
            if ($this->isRequired && !$this->structureOnly) {
                $fail($this->requiredMessage($config, $groupName));
            }
            return;
        }

        if (!is_array($value) || !array_is_list($value)) {
            $fail(trans('validation.repeater.must_be_list', ['name' => $groupName]));
            return;
        }

        if (count($value) > $config['max_entries']) {
            $fail(trans('validation.repeater.too_many', [
                'name' => $groupName,
                'max' => $config['max_entries'],
            ]));
            return;
        }

        // The byte budget is checked before per-entry work: a payload built to
        // exhaust memory must be refused, not walked.
        $encoded = json_encode($value);
        if (is_string($encoded) && strlen($encoded) > RepeaterSchema::MAX_BYTES_PER_SUBMISSION) {
            $fail(trans('validation.repeater.too_large', ['name' => $groupName]));
            return;
        }

        $childFields = $config['fields'];
        $childById = [];
        foreach ($childFields as $child) {
            if (isset($child['id']) && is_string($child['id'])) {
                $childById[$child['id']] = $child;
            }
        }
        $archivedIds = array_fill_keys(RepeaterSchema::archivedChildIds($this->property), true);

        if (count($value) * max(1, count($childById)) > RepeaterSchema::MAX_CELLS_PER_SUBMISSION) {
            $fail(trans('validation.repeater.too_many', [
                'name' => $groupName,
                'max' => (int) floor(RepeaterSchema::MAX_CELLS_PER_SUBMISSION / max(1, count($childById))),
            ]));
            return;
        }

        $filledEntries = 0;
        // Structural problems suppress the counting checks below. A crafted
        // or stale entry would otherwise produce two messages for one cause
        // - "this entry is invalid" *and* "you have not filled in enough
        // entries" - and the second one tells the respondent to do something
        // that would not help.
        $sawStructuralError = false;

        foreach ($value as $index => $entry) {
            $position = $index + 1;

            if (!is_array($entry) || array_is_list($entry)) {
                $fail(trans('validation.repeater.entry_invalid', [
                    'entry' => $entryLabel,
                    'position' => $position,
                ]));
                $sawStructuralError = true;
                continue;
            }

            // A key that matches no configured child is either a stale answer
            // from a group whose shape changed, or a crafted payload. Either
            // way it has no column to land in, so it is refused rather than
            // silently carried into storage.
            foreach (array_keys($entry) as $key) {
                if (!isset($childById[$key]) && !isset($archivedIds[$key])) {
                    $fail(trans('validation.repeater.unknown_field', [
                        'entry' => $entryLabel,
                        'position' => $position,
                    ]));
                    $sawStructuralError = true;
                    continue 2;
                }
            }

            $activeIds = array_fill_keys(array_keys($childById), true);
            if (collect($childFields)->contains(fn ($child) => isset($child['show_when']))) {
                $state = app(ComputedFieldResolver::class)->resolveRepeaterEntryState($this->property, $entry, $this->properties, $this->answers);
                $entry = $state['values'];
                $value[$index] = $entry;
                $activeIds = array_fill_keys($state['active_ids'], true);
            }
            if (RepeaterSchema::entryIsEmpty($entry, $this->property)) {
                continue;
            }

            $filledEntries++;

            foreach ($childFields as $child) {
                if (isset($activeIds[$child['id'] ?? ''])) {
                    $this->validateCell($child, $entry, $entryLabel, $position, $attribute, $fail);
                }
            }
        }

        if ($sawStructuralError || $this->structureOnly) {
            return;
        }

        if ($filledEntries > 0 && $filledEntries < $config['min_entries']) {
            $fail(trans('validation.repeater.not_enough', [
                'name' => $groupName,
                'min' => $config['min_entries'],
            ]));
            return;
        }

        if ($filledEntries === 0) {
            if ($this->isRequired) {
                $fail($this->requiredMessage($config, $groupName));
                return;
            }

            // Nothing to add up.
            return;
        }

        $this->validateTotal($config, $groupName, $value, $attribute, $fail);
    }

    private function requiredMessage(array $config, string $groupName): string
    {
        $minimum = max($config['min_entries'], 1);
        $availability = RepeaterSchema::definitionAvailability($this->property);
        if (!$availability['has_unconditional_input']) {
            $inputIds = array_filter(array_column(array_filter($config['fields'], fn ($field) =>
                ($field['type'] ?? null) !== 'computed' && !RepeaterSchema::flag($field['hidden'] ?? false)), 'id'), 'is_string');
            $state = $inputIds === [] ? null : app(ComputedFieldResolver::class)->resolveRepeaterEntryState(
                $this->property, [], $this->properties, $this->answers,
            );
            if ($inputIds === [] || array_intersect($inputIds, $state['visible_ids']) === []) {
                $items = $minimum === 1 ? 'פריט אחד' : "{$minimum} פריטים";
                $recovery = $availability['has_input']
                    ? 'שנו תשובה שמשפיעה על הצגת השאלות, או פנו לבעל הטופס לעדכון התנאים.'
                    : 'פנו לבעל הטופס כדי שיוסיף שאלה גלויה או יעדכן את חובת המילוי של הרשימה.';
                return "צריך למלא לפחות {$items} ברשימה \"{$groupName}\", אבל כרגע אין בה שאלות שאפשר לענות עליהן. {$recovery}";
            }
        }
        return trans('validation.repeater.required', ['name' => $groupName, 'min' => $minimum]);
    }

    /**
     * Validate one cell against its child field's own type rules.
     *
     * Reuses Laravel's validator rather than hand-rolling per-type checks, so
     * a child number field behaves exactly like a top-level number field and
     * the two cannot drift apart.
     */
    private function validateCell(array $child, array $entry, string $entryLabel, int $position, string $attribute, Closure $fail): void
    {
        $id = $child['id'] ?? null;
        if (!is_string($id) || $id === '') {
            return;
        }

        $childName = is_string($child['name'] ?? null) && trim($child['name']) !== ''
            ? $child['name']
            : trans('validation.property.unnamed_field');

        // The resolver owns read-only calculations, not respondent input.
        if (($child['type'] ?? null) === 'computed') {
            return;
        }
        $hidden = !empty($child['hidden']);

        $cellFail = function (string $message) use ($fail, $attribute, $position, $id): void {
            $this->validator?->errors()->add($attribute . '.' . ($position - 1) . '.' . $id, $message);
            $fail($message);
        };
        $raw = $entry[$id] ?? null;
        $isBlank = RepeaterCell::isBlank($raw);

        if ($isBlank) {
            if (!$hidden && !empty($child['required']) && !$this->structureOnly) {
                $cellFail(trans('validation.repeater.cell_required', [
                    'field' => $childName,
                    'entry' => $entryLabel,
                    'position' => $position,
                ]));
            }
            return;
        }

        // Hidden legacy prefills cannot require an answer, but they still
        // reach storage and must obey the same card-data prohibition.
        $rules = $hidden && ($child['type'] ?? null) !== 'select'
            ? (in_array($child['type'] ?? null, ['text', 'number'], true) ? [new NoPaymentCardNumberRule($this->formTakesPayments)] : [])
            : RepeaterCell::rules($child, !$hidden && !empty($child['required']) && !$this->structureOnly, $this->formTakesPayments);
        if ($rules === []) {
            return;
        }

        $validator = Validator::make(['value' => $raw], ['value' => $rules]);
        if ($validator->fails()) {
            $cellFail(trans('validation.repeater.cell_invalid', [
                'field' => $childName,
                'entry' => $entryLabel,
                'position' => $position,
                'reason' => $validator->errors()->first('value'),
            ]));
        }
    }

    /**
     * The optional "the amounts must add up" guard.
     *
     * Compared as exact decimals rather than floats. This exists precisely
     * because someone is reconciling money: 100.10 + 100.10 + 99.80 has to
     * equal 300.00, and binary floating point makes that a coin toss.
     */
    private function validateTotal(array $config, string $groupName, array $entries, string $attribute, Closure $fail): void
    {
        $totalField = $config['total_field'];
        $target = $config['total_must_equal'];
        if ($totalField === null || $target === null) {
            return;
        }

        if (!array_key_exists($target, $this->answers)) {
            return;
        }

        $expected = $this->answers[$target];
        if ($expected === null || $expected === '' || !is_numeric($expected)) {
            return;
        }

        $sum = BigDecimal::zero();
        $sawValue = false;
        $computedTotal = collect($config['fields'])->first(fn ($field) => ($field['id'] ?? null) === $totalField && ($field['type'] ?? null) === 'computed');
        foreach ($entries as $index => $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $cell = $entry[$totalField] ?? null;
            $decimal = $this->toDecimal($cell);
            if ($decimal === null) {
                if ($computedTotal && isset($computedTotal['show_when']) && !array_key_exists($totalField, $entry)) {
                    continue;
                }
                if ($computedTotal && !RepeaterSchema::entryIsEmpty($entry, $this->property)) {
                    $message = trans('validation.repeater.cell_required', [
                        'entry' => $config['entry_label'] ?: trans('validation.repeater.default_entry_label'),
                        'position' => $index + 1,
                        'field' => $computedTotal['name'] ?? $totalField,
                    ]);
                    $this->validator?->errors()->add($attribute . '.' . $index . '.' . $totalField, $message);
                    $fail($message);
                    return;
                }
                continue;
            }
            $sawValue = true;
            $sum = $sum->plus($decimal);
        }

        if (!$sawValue) {
            return;
        }

        $target = $this->toDecimal($expected);
        if ($target === null || $sum->compareTo($target) === 0) {
            return;
        }

        $fail(trans('validation.repeater.total_mismatch', [
            'name' => $groupName,
            'label' => $config['total_label'] ?: trans('validation.repeater.default_total_label'),
            'sum' => $this->humanNumber($sum),
            'expected' => $this->humanNumber($target),
        ]));
    }

    /**
     * Exact decimal, or null when the value is not a usable number.
     *
     * `brick/math` rather than floats or bcmath: floats make 100.10 + 100.10
     * + 99.80 == 300.00 a coin toss, and bcmath is an optional extension this
     * deployment cannot assume. brick/math ships with the framework itself.
     */
    private function toDecimal(mixed $value): ?BigDecimal
    {
        if ($value === null || $value === '' || is_bool($value) || is_array($value)) {
            return null;
        }
        if (!is_numeric($value)) {
            return null;
        }

        try {
            return is_float($value)
                // A float literal has no exact decimal spelling; go through a
                // fixed representation so 0.1 is 0.1 and not 0.1000000000000000055.
                ? BigDecimal::of(number_format($value, 6, '.', ''))
                : BigDecimal::of((string) $value);
        } catch (MathException) {
            return null;
        }
    }

    private function humanNumber(BigDecimal $decimal): string
    {
        try {
            return (string) $decimal->stripTrailingZeros();
        } catch (MathException) {
            return (string) $decimal;
        }
    }

    private function groupName(): string
    {
        $name = $this->property['name'] ?? null;

        return is_string($name) && trim($name) !== ''
            ? $name
            : trans('validation.property.unnamed_field');
    }
}
