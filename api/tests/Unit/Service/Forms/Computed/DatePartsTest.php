<?php

use App\Models\Forms\Form;
use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\Computed\DateParts;
use Tests\TestCase;

uses(TestCase::class);

function calendarPartCases(): array
{
    $cases = json_decode(file_get_contents(__DIR__ . '/../../../../../../client/test/fixtures/computed-date-parts.json'), true, 512, JSON_THROW_ON_ERROR);
    return array_map(fn ($case) => [$case['answer'], $case['expected']], $cases);
}

beforeEach(function () {
    config(['formy.computed_fields' => true]);
});

it('uses the same strict entered-calendar contract as the client', function (mixed $answer, ?array $expected) {
    expect(DateParts::fromAnswer($answer))->toBe($expected);

    $form = new Form();
    $form->properties = [
        ['id' => 'invoice_date', 'type' => 'date'],
        ...array_map(fn ($part) => ['id' => $part, 'type' => 'computed', 'formula' => strtoupper($part) . '({invoice_date})'], DateParts::PARTS),
    ];
    $values = app(ComputedFieldResolver::class)->resolveForForm($form, ['invoice_date' => $answer]);
    foreach (DateParts::PARTS as $part) {
        expect($values[$part])->toBe($expected === null ? null : (float) $expected[$part]);
    }
})->with(calendarPartCases());

it('does not shift the month across timezones or redundant parentheses', function () {
    $form = new Form();
    $form->properties = [
        ['id' => 'date', 'type' => 'date'],
        ['id' => 'month', 'type' => 'computed', 'formula' => 'ROUND(MONTH( (({date})) ))'],
        ['id' => 'period', 'type' => 'computed', 'formula' => 'YEAR({date}) * 100 + MONTH({date})'],
    ];
    $original = date_default_timezone_get();
    try {
        foreach (['UTC', 'America/Los_Angeles', 'Asia/Jerusalem'] as $zone) {
            date_default_timezone_set($zone);
            expect(app(ComputedFieldResolver::class)->resolveForForm($form, ['date' => '2026-03-01T00:01:00+03:00']))
                ->toBe(['month' => 3.0, 'period' => 202603.0]);
        }
    } finally {
        date_default_timezone_set($original);
    }
});

it('supports date references in legacy mention formulas without falling back to UTC', function () {
    $form = new Form();
    $form->properties = [
        ['id' => 'date', 'type' => 'date'],
        ['id' => 'month', 'type' => 'computed', 'formula' => '<p>MONTH(<span mention="true" mention-field-id="date">תאריך</span>)</p>'],
    ];
    expect(app(ComputedFieldResolver::class)->resolveForForm($form, ['date' => '2026-03-01T00:01:00+03:00']))
        ->toBe(['month' => 3.0]);
});

it('keeps date function arity and numeric epoch semantics bounded', function () {
    $evaluator = new ArithmeticExpressionEvaluator();
    expect($evaluator->evaluate('MONTH(0)'))->toBe(1.0)
        ->and($evaluator->evaluate('DAY(-1)'))->toBe(31.0)
        ->and($evaluator->evaluate('YEAR(0)'))->toBe(1970.0)
        ->and($evaluator->evaluate('MONTH()'))->toBeNull()
        ->and($evaluator->evaluate('MONTH(1,2)'))->toBeNull()
        ->and($evaluator->evaluate('YEAR(999999999999999999)'))->toBeNull();
});

it('does not turn adjacent reference tokens or date calls into one number', function () {
    $form = new Form();
    $form->properties = [
        ['id' => 'date', 'type' => 'date'],
        ['id' => 'amount', 'type' => 'number'],
        ['id' => 'bad', 'type' => 'computed', 'formula' => 'MONTH({date})2'],
        ['id' => 'also_bad', 'type' => 'computed', 'formula' => '{amount}{amount}'],
    ];
    expect(app(ComputedFieldResolver::class)->resolveForForm($form, ['date' => '2026-03-01', 'amount' => 5]))
        ->toBe(['bad' => null, 'also_bad' => null]);
});
