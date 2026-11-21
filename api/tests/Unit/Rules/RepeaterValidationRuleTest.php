<?php

use App\Rules\RepeaterValidationRule;
use App\Service\Forms\RepeaterSchema;
use Tests\TestCase;

uses(TestCase::class);

function repeaterAnswerProperty(array $overrides = []): array
{
    return array_merge([
        'id' => 'group-1',
        'name' => 'סעיפים תקציביים',
        'type' => 'repeater',
        'entry_label' => 'סעיף',
        'repeater' => [
            'fields' => [
                [
                    'id' => 'cat',
                    'name' => 'סעיף תקציבי',
                    'type' => 'select',
                    'required' => true,
                    'select' => ['options' => [
                        ['id' => 'a', 'name' => 'סעיף א'],
                        ['id' => 'b', 'name' => 'סעיף ב'],
                        ['id' => 'c', 'name' => 'סעיף ג'],
                    ]],
                ],
                ['id' => 'amount', 'name' => 'סכום', 'type' => 'number', 'required' => true],
            ],
        ],
    ], $overrides);
}

/** @return array<int, string> */
function repeaterFailures(array $property, mixed $value, bool $required = false, array $answers = []): array
{
    $messages = [];
    (new RepeaterValidationRule($property, $required, $answers))
        ->validate('group-1', $value, function ($message) use (&$messages) {
            $messages[] = is_string($message) ? $message : (string) $message;
        });

    return $messages;
}

it('accepts a well formed list of entries', function () {
    $failures = repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => 'סעיף ב', 'amount' => 100],
        ['cat' => 'סעיף ג', 'amount' => 100],
    ], true);

    expect($failures)->toBe([]);
});

it('accepts option ids as well as names so an API caller is not punished', function () {
    $failures = repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'a', 'amount' => 100],
    ], true);

    expect($failures)->toBe([]);
});

it('requires at least one filled entry when the group is required', function () {
    expect(repeaterFailures(repeaterAnswerProperty(), null, true))->toHaveCount(1);
    expect(repeaterFailures(repeaterAnswerProperty(), [], true))->toHaveCount(1);
});

it('stays quiet when the group is optional and untouched', function () {
    expect(repeaterFailures(repeaterAnswerProperty(['min_entries' => 0]), null, false))->toBe([]);
    expect(repeaterFailures(repeaterAnswerProperty(['min_entries' => 0]), [], false))->toBe([]);
});

it('does not count an entirely blank entry towards the minimum', function () {
    // A group with `min_entries: 2` renders two blank rows on open. Counting
    // them would let a respondent submit nothing and call it two answers.
    $failures = repeaterFailures(repeaterAnswerProperty(['min_entries' => 2]), [
        ['cat' => null, 'amount' => null],
        ['cat' => null, 'amount' => null],
    ], true);

    expect($failures)->toHaveCount(1);
});

it('treats blank rows in an optional group as no answer at all', function () {
    // The rows are there because the group opened with them, not because the
    // respondent chose anything. A minimum is a floor on a group someone
    // decided to fill; it must not quietly make an optional group required.
    $failures = repeaterFailures(repeaterAnswerProperty(['min_entries' => 2]), [
        ['cat' => null, 'amount' => null],
        ['cat' => null, 'amount' => null],
    ]);

    expect($failures)->toBe([]);
});

it('stays quiet when an optional group is left empty despite a minimum', function () {
    // `min_entries` defaults to 1, so reading it as "required" would make every
    // optional group required by accident.
    expect(repeaterFailures(repeaterAnswerProperty(), null))->toBe([]);
    expect(repeaterFailures(repeaterAnswerProperty(), []))->toBe([]);
    expect(repeaterFailures(repeaterAnswerProperty(['min_entries' => 3]), []))->toBe([]);
});

it('still holds a partly filled optional group to its minimum', function () {
    $failures = repeaterFailures(repeaterAnswerProperty(['min_entries' => 2]), [
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => null, 'amount' => null],
    ]);

    expect($failures)->toHaveCount(1);
});

it('refuses a payload that is not a list of entries', function () {
    expect(repeaterFailures(repeaterAnswerProperty(), ['cat' => 'סעיף א']))->toHaveCount(1);
    expect(repeaterFailures(repeaterAnswerProperty(), 'סעיף א'))->toHaveCount(1);
    expect(repeaterFailures(repeaterAnswerProperty(), [['סעיף א', 100]]))->toHaveCount(1);
});

it('holds the per-group entry cap', function () {
    $entries = [];
    for ($i = 0; $i < 6; $i++) {
        $entries[] = ['cat' => 'סעיף א', 'amount' => 1];
    }

    expect(repeaterFailures(repeaterAnswerProperty(['max_entries' => 5]), $entries))->toHaveCount(1);
});

it('holds the platform cell budget regardless of the configured cap', function () {
    $entries = [];
    for ($i = 0; $i < RepeaterSchema::ENTRIES_CEILING; $i++) {
        $entries[] = ['cat' => 'סעיף א', 'amount' => 1];
    }

    // 100 entries x 2 children = 200 cells: still inside the 1000 budget.
    expect(repeaterFailures(repeaterAnswerProperty(['max_entries' => 100]), $entries))->toBe([]);
});

it('refuses a key that matches no configured child field', function () {
    // Either a stale answer from a group whose shape changed, or a crafted
    // payload. Neither has a column to land in.
    $failures = repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'סעיף א', 'amount' => 100, 'injected' => 'x'],
    ]);

    expect($failures)->toHaveCount(1);
});

it('requires a required child field in every filled entry', function () {
    $failures = repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'סעיף א', 'amount' => null],
    ]);

    expect($failures)->toHaveCount(1);
    expect($failures[0])->toContain('סכום');
});

it('names the entry by position so the respondent can find it', function () {
    $failures = repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => 'סעיף ב', 'amount' => null],
    ]);

    expect($failures[0])->toContain('סעיף 2');
});

it('applies the child field type rules to each cell', function () {
    expect(repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'סעיף א', 'amount' => 'שלוש מאות'],
    ]))->toHaveCount(1);

    // An option that was never on offer.
    expect(repeaterFailures(repeaterAnswerProperty(), [
        ['cat' => 'סעיף ד', 'amount' => 100],
    ]))->toHaveCount(1);
});

it('enforces the totals guard with exact decimals', function () {
    $property = repeaterAnswerProperty([
        'total_field' => 'amount',
        'total_must_equal' => 'invoice-total',
        'total_label' => 'סכום החשבונית',
    ]);

    // Floating point makes this the exact case that quietly fails:
    // 100.10 + 100.10 + 99.80 is not 300.0 in binary.
    expect(repeaterFailures($property, [
        ['cat' => 'סעיף א', 'amount' => '100.10'],
        ['cat' => 'סעיף ב', 'amount' => '100.10'],
        ['cat' => 'סעיף ג', 'amount' => '99.80'],
    ], true, ['invoice-total' => '300.00']))->toBe([]);

    $failures = repeaterFailures($property, [
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => 'סעיף ב', 'amount' => 100],
    ], true, ['invoice-total' => 300]);

    expect($failures)->toHaveCount(1);
    expect($failures[0])->toContain('200');
    expect($failures[0])->toContain('300');
});

it('skips the totals guard when the target has no answer', function () {
    $property = repeaterAnswerProperty([
        'total_field' => 'amount',
        'total_must_equal' => 'invoice-total',
    ]);

    expect(repeaterFailures($property, [
        ['cat' => 'סעיף א', 'amount' => 100],
    ], true, ['invoice-total' => null]))->toBe([]);

    expect(repeaterFailures($property, [
        ['cat' => 'סעיף א', 'amount' => 100],
    ], true, []))->toBe([]);
});

it('accepts an unfinished draft on the autosave path', function () {
    $property = repeaterAnswerProperty([
        'min_entries' => 3,
        'total_field' => 'amount',
        'total_must_equal' => 'invoice-total',
    ]);

    // Mid-typing: one entry started, required cell blank, nothing adds up.
    // Refusing this would make autosave impossible.
    $messages = [];
    (new RepeaterValidationRule($property, true, ['invoice-total' => 300], true))
        ->validate('group-1', [['cat' => 'סעיף א', 'amount' => null]], function ($m) use (&$messages) {
            $messages[] = (string) $m;
        });

    expect($messages)->toBe([]);
});

it('still bounds structure on the autosave path', function () {
    // The partial path persists `all()`, so an unbounded or malformed list
    // saved as a draft is an unbounded or malformed list in the database.
    $structural = function (mixed $value, array $overrides = []) {
        $messages = [];
        (new RepeaterValidationRule(repeaterAnswerProperty($overrides), false, [], true))
            ->validate('group-1', $value, function ($m) use (&$messages) {
                $messages[] = (string) $m;
            });

        return $messages;
    };

    expect($structural('סעיף א'))->toHaveCount(1);
    expect($structural([['cat' => 'סעיף א', 'injected' => 'x']]))->toHaveCount(1);
    expect($structural(
        array_fill(0, 6, ['cat' => 'סעיף א', 'amount' => 1]),
        ['max_entries' => 5]
    ))->toHaveCount(1);
    expect($structural(null))->toBe([]);
});
