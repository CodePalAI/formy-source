<?php

use App\Service\Forms\FormLogicConditionChecker;

/**
 * Server half of the field-reference parity contract.
 *
 * A date condition can compare against another field ("date A equals «date B»"),
 * which the editor stores as a mention span. `resolveConditionValue` collapses
 * that span to null whenever the referenced field is unanswered — the state
 * every form is in on first render.
 *
 * The browser evaluates the same conditions to decide what the respondent sees,
 * so the two engines have to agree. When they did not, the browser could hide a
 * block the server still considered visible and required, and AnswerFormRequest
 * rejected the submission for a field the respondent was never shown.
 *
 * The mirrored browser cases live in
 * client/test/unit/condition-field-reference.test.ts — keep the two tables in
 * step.
 */
function fieldReferenceSpan(string $fieldId, string $label = 'B', string $fallback = ''): string
{
    return sprintf(
        '<span mention="true" mention-field-id="%s" mention-field-name="%s" mention-fallback="%s" contenteditable="false" class="mention-item">%s</span>',
        $fieldId,
        $label,
        $fallback,
        $label
    );
}

function evaluateFieldReference(string $operator, array $formData, string $type = 'date'): bool
{
    return FormLogicConditionChecker::conditionsMet([
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => 'start_date',
            'value' => [
                'property_meta' => ['id' => 'start_date', 'type' => $type],
                'operator' => $operator,
                'value' => fieldReferenceSpan('end_datetime'),
            ],
        ]],
    ], $formData);
}

$bothEmpty = ['start_date' => null, 'end_datetime' => null];

it('reports a date reference operator as unmet while both fields are empty', function (string $operator) use ($bothEmpty) {
    expect(evaluateFieldReference($operator, $bothEmpty))->toBeFalse();
})->with(['equals', 'before', 'after', 'on_or_before', 'on_or_after']);

it('reports does_not_equal as met on a text field while both are empty', function () {
    // `does_not_equal` is not routed on a date property — neither engine has a
    // case for it — so the negation parity is pinned where it is dispatched:
    // textConditionMet -> !checkEquals.
    $met = FormLogicConditionChecker::conditionsMet([
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => 'note',
            'value' => [
                'property_meta' => ['id' => 'note', 'type' => 'text'],
                'operator' => 'does_not_equal',
                'value' => fieldReferenceSpan('other_note', 'Other'),
            ],
        ]],
    ], ['note' => null, 'other_note' => null]);

    expect($met)->toBeTrue();
});

it('leaves does_not_equal unrouted on a date property', function () use ($bothEmpty) {
    // Documents the shared gap rather than papering over it: both engines fall
    // through their date switch to false. Pinned so a future operator addition
    // has to be made on both sides at once.
    expect(evaluateFieldReference('does_not_equal', $bothEmpty))->toBeFalse();
});

it('reports equals as unmet when only one side is answered', function (array $formData) {
    expect(evaluateFieldReference('equals', $formData))->toBeFalse();
})->with([
    'only the referenced field is answered' => [['start_date' => null, 'end_datetime' => '2026-03-01']],
    'only the compared field is answered' => [['start_date' => '2026-03-01', 'end_datetime' => null]],
]);

it('still matches once both fields carry the same answer', function () {
    $answered = ['start_date' => '2026-03-01', 'end_datetime' => '2026-03-01'];

    expect(evaluateFieldReference('equals', $answered))->toBeTrue();
    expect(evaluateFieldReference('on_or_before', $answered))->toBeTrue();
    expect(evaluateFieldReference('on_or_after', $answered))->toBeTrue();
});

it('keeps comparing a literal false, zero and empty string', function ($value, $fieldValue, bool $expected) {
    // isset() is true for all three, so the null guard must not swallow them.
    // Routed through a text property because a checkbox condition compares
    // against true directly and never reaches checkEquals.
    $met = FormLogicConditionChecker::conditionsMet([
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => 'answer',
            'value' => [
                'property_meta' => ['id' => 'answer', 'type' => 'text'],
                'operator' => 'equals',
                'value' => $value,
            ],
        ]],
    ], ['answer' => $fieldValue]);

    expect($met)->toBe($expected);
})->with([
    'false against false' => [false, false, true],
    'zero against zero' => [0, 0, true],
    'empty string against empty string' => ['', '', true],
    'false against true' => [false, true, false],
]);
