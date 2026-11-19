<?php

use App\Models\Forms\Form;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\RepeaterDisplay;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use Tests\TestCase;

uses(TestCase::class);

function repeatedCalculation(array $extraChildren = [], array $topLevel = []): Form
{
    $form = new Form();
    $form->id = 345;
    $form->properties = [
        ...$topLevel,
        [
            'id' => 'lines',
            'type' => 'repeater',
            'name' => 'סעיפים',
            'repeater' => ['fields' => [
                ['id' => 'category', 'type' => 'text', 'name' => 'סעיף'],
                ['id' => 'amount', 'type' => 'number', 'name' => 'סכום'],
                ['id' => 'report', 'type' => 'computed', 'name' => 'סכום לדוח', 'hidden' => true, 'formula' => '-{amount}'],
                ...$extraChildren,
            ]],
        ],
    ];
    return $form;
}

beforeEach(function () {
    config(['formy.computed_fields' => true]);
});

it('recomputes every hidden reporting cell and leaves blank rows empty', function () {
    $form = repeatedCalculation();
    $answers = ['lines' => [
        ['category' => 'א', 'amount' => 100, 'report' => 999],
        ['category' => 'ב', 'amount' => '25.5'],
        ['category' => null, 'amount' => null, 'report' => 42],
        ['category' => 'ג', 'amount' => 0],
    ]];
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, $answers);
    expect(array_column($values['lines'], 'report'))->toBe([-100.0, -25.5, null, 0.0])
        ->and($answers['lines'][0]['report'])->toBe(999);
});

it('persists decimal item calculations without binary float artifacts', function () {
    $form = repeatedCalculation([
        ['id' => 'vat', 'type' => 'computed', 'name' => 'מע״מ', 'formula' => '{amount} + 0.2'],
    ]);

    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, [
        'lines' => [['amount' => 0.1]],
    ]);

    expect(json_encode($values['lines'][0]['vat']))->toBe('0.3');
});

it('resolves later siblings and top-level calculations using the existing engine', function () {
    $form = repeatedCalculation([
        ['id' => 'converted', 'type' => 'computed', 'formula' => '{later} * {factor}'],
        ['id' => 'later', 'type' => 'computed', 'formula' => '-{report}'],
    ], [
        ['id' => 'rate', 'type' => 'number'],
        ['id' => 'factor', 'type' => 'computed', 'formula' => '{rate} + 1'],
    ]);
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, [
        'rate' => 2, 'factor' => 999, 'lines' => [['amount' => 10], ['amount' => 20]],
    ]);
    expect(array_column($values['lines'], 'converted'))->toBe([30.0, 60.0]);
});

it('ignores forged cyclic values and deleted dependencies while retaining unrelated results', function () {
    $form = repeatedCalculation([
        ['id' => 'a', 'type' => 'computed', 'formula' => '{b}'],
        ['id' => 'b', 'type' => 'computed', 'formula' => '{a}'],
        ['id' => 'old', 'type' => 'computed', 'formula' => '{deleted} * 2'],
    ]);
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, [
        'deleted' => 12,
        'lines' => [['amount' => 10, 'a' => 1, 'b' => 2, 'deleted' => 99, 'old' => 198]],
    ]);
    expect($values['lines'][0])->toMatchArray(['report' => -10.0, 'a' => null, 'b' => null, 'old' => null]);
});

it('gives sibling ids priority and uses trusted hidden child prefills', function () {
    $form = repeatedCalculation([
        ['id' => 'rate', 'type' => 'number', 'hidden' => true, 'prefill' => 2],
        ['id' => 'converted', 'type' => 'computed', 'formula' => '{amount} * {rate}'],
    ], [['id' => 'amount', 'type' => 'number']]);
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, [
        'amount' => 999, 'lines' => [['amount' => 10, 'rate' => 999]],
    ]);
    expect($values['lines'][0])->toMatchArray(['rate' => 2, 'report' => -10.0, 'converted' => 20.0]);
});

it('clears calculations when their input is erased during an edit', function () {
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm(repeatedCalculation(), [
        'lines' => [['category' => 'א', 'amount' => null, 'report' => -100]],
    ]);
    expect($values['lines'][0]['report'])->toBeNull();
});

it('does not retain client calculations while the feature is disabled', function () {
    config(['formy.computed_fields' => false]);
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm(repeatedCalculation(), [
        'lines' => [['amount' => 10, 'report' => 999]],
    ]);
    expect($values['lines'][0]['report'])->toBeNull();
});

it('bounds calculations across groups and cannot reuse capped top-level values', function () {
    $fields = array_map(fn ($i) => ['id' => 'top' . $i, 'type' => 'computed', 'formula' => '1'], range(1, 50));
    $form = repeatedCalculation([], $fields);
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, [
        'top1' => 999, 'lines' => [['amount' => 10, 'report' => 999]],
    ]);
    expect($values['lines'][0]['report'])->toBeNull();
});

it('shares empty-row rules with compaction', function () {
    $group = repeatedCalculation()->properties[0];
    expect(RepeaterSchema::entryIsEmpty(['amount' => null, 'report' => 10], $group))->toBeTrue()
        ->and(RepeaterSchema::entryIsEmpty(['amount' => 0, 'report' => 0], $group))->toBeFalse();
});

it('ignores row identity and does not evaluate constants or parent references for otherwise empty rows', function () {
    $form = repeatedCalculation([
        ['id' => 'constant', 'type' => 'computed', 'formula' => '42'],
        ['id' => 'parent_value', 'type' => 'computed', 'formula' => '{factor}'],
    ], [['id' => 'factor', 'type' => 'number']]);
    $row = [RepeaterSchema::ENTRY_INDEX_KEY => 0];
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, [
        'factor' => 7, 'lines' => [$row],
    ]);
    expect(RepeaterSchema::entryIsEmpty($row, []))->toBeTrue()
        ->and($values['lines'][0]['constant'])->toBeNull()
        ->and($values['lines'][0]['parent_value'])->toBeNull();
});

it('ignores archived derived and hidden values but retains them on genuinely filled rows', function (array $definition) {
    $property = repeatedCalculation([['id' => 'internal', 'type' => 'text', 'hidden' => true]])->properties[0];
    $property['repeater']['removed_fields'] = [['id' => 'retired', ...$definition]];
    $cleared = ['amount' => null, 'report' => 42, 'internal' => 'prefill', 'retired' => -100];
    $filled = array_replace($cleared, ['amount' => 50, RepeaterSchema::ENTRY_INDEX_KEY => 0]);
    expect(RepeaterSchema::entryIsEmpty($cleared, $property))->toBeTrue()
        ->and(RepeaterSchema::entryIsEmpty($filled, $property))->toBeFalse()
        ->and($filled['retired'])->toBe(-100);
})->with([
    'computed' => [['type' => 'computed']],
    'hidden computed' => [['type' => 'computed', 'hidden' => true]],
    'hidden input' => [['type' => 'text', 'hidden' => true]],
]);

it('counts legitimate archived inputs as answers even when current inputs are cleared', function ($value, $hidden = null) {
    $property = repeatedCalculation()->properties[0];
    $property['repeater']['removed_fields'] = [['id' => 'retired', 'type' => 'text', 'hidden' => $hidden]];
    expect(RepeaterSchema::entryIsEmpty([
        'amount' => null, 'report' => -100, 'retired' => $value, RepeaterSchema::ENTRY_INDEX_KEY => 0,
    ], $property))->toBeFalse();
})->with([
    'zero' => [0],
    'text' => ['Original answer'],
    'false flag' => [0, false],
    'numeric zero flag' => [0, 0],
    'string zero flag' => [0, '0'],
]);

it('prefers a restored current field over an archived definition with the same id', function (string $activeType, string $archivedType, bool $empty) {
    $property = ['repeater' => [
        'fields' => [['id' => 'restored', 'type' => $activeType]],
        'removed_fields' => [['id' => 'restored', 'type' => $archivedType]],
    ]];
    expect(RepeaterSchema::entryIsEmpty(['restored' => 0], $property))->toBe($empty);
})->with([
    'visible input restored' => ['number', 'computed', false],
    'computed field restored' => ['computed', 'number', true],
]);

it('changes the formula hash when only a child calculation changes', function () {
    $form = repeatedCalculation();
    $before = ComputedFieldResolver::formulaHash($form);
    $properties = $form->properties;
    $properties[0]['repeater']['fields'][2]['formula'] = '-{amount} * 2';
    $form->properties = $properties;
    expect($before)->not->toBeNull()
        ->and(ComputedFieldResolver::formulaHash($form))->not->toBe($before);
});

it('includes child option scores in the calculation snapshot hash', function () {
    $form = repeatedCalculation([
        ['id' => 'category_score', 'type' => 'computed', 'formula' => '{category}'],
    ]);
    $properties = $form->properties;
    $properties[0]['repeater']['fields'][0] = [
        'id' => 'category', 'type' => 'select', 'name' => 'סעיף',
        'option_scores_enabled' => true,
        'select' => ['options' => [['id' => 'a', 'name' => 'ציוד', 'score' => 5]]],
    ];
    $form->properties = $properties;
    $before = ComputedFieldResolver::formulaHash($form);
    $properties[0]['repeater']['fields'][0]['select']['options'][0]['score'] = 10;
    $form->properties = $properties;
    expect(ComputedFieldResolver::formulaHash($form))->not->toBe($before);
});

it('retains hidden reporting cells in snapshots and human-readable summaries', function () {
    $fields = [
        ['id' => 'report', 'type' => 'computed', 'name' => 'סכום לדוח', 'hidden' => true],
        ['id' => 'duration', 'type' => 'computed', 'name' => 'משך', 'mode' => 'time_difference', 'output_format' => 'hours_minutes', 'negative_behavior' => 'show'],
    ];
    $text = RepeaterDisplay::line([['report' => -100, 'duration' => 12600]], $fields);
    expect($text)->toContain('סכום לדוח: -100')->not->toContain('12600');
    $snapshot = RepeaterSnapshot::capture(repeatedCalculation()->properties);
    expect($snapshot['groups']['lines']['fields'][2])->toMatchArray(['type' => 'computed', 'hidden' => true]);
});
