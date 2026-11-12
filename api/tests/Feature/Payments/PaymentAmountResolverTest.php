<?php

use App\Models\Forms\Form;
use App\Service\Payments\AmountResolution;
use App\Service\Payments\PaymentAmountResolver;

/*
|--------------------------------------------------------------------------
| The amount a response owes
|--------------------------------------------------------------------------
|
| Worked out on the server from the form and the answers as they count: a
| fixed price, the price of the chosen option(s), or a total the server
| computes itself. Nothing the browser says about an amount is read. The
| client mirror (resolvePaymentAmount.js) is display only.
|
*/

beforeEach(function () {
    config([
        'formy.computed_fields' => true,
        'payments.cardcom.min_amount' => '1.00',
        'payments.cardcom.max_amount' => '50000.00',
    ]);
});

function resolverForm(array $block, array $fields = []): Form
{
    $form = new Form();
    $form->id = 0;
    $form->title = 'סדנה';
    $form->properties = [
        ...$fields,
        ['id' => 'pay', 'name' => 'תשלום', 'type' => 'payment', 'provider' => 'cardcom', 'connection_id' => 'c1', ...$block],
    ];

    return $form;
}

function resolveAmount(Form $form, array $answers = []): AmountResolution
{
    return app(PaymentAmountResolver::class)->resolve($form, $answers);
}

function courseSelect(string $type = 'select'): array
{
    return [
        'id' => 'course',
        'name' => 'מסלול',
        'type' => $type,
        $type => ['options' => [
            ['id' => 'o-basic', 'name' => 'בסיסי'],
            ['id' => 'o-pro', 'name' => 'מתקדם'],
            ['id' => 'o-free', 'name' => 'שיעור ניסיון'],
        ]],
    ];
}

const COURSE_PRICES = ['o-basic' => '120', 'o-pro' => '180.50', 'o-free' => null];

describe('fixed', function () {
    it('owes the configured amount, in agorot', function () {
        $resolution = resolveAmount(resolverForm(['amount_source' => 'fixed', 'amount' => '180']));

        expect($resolution->isOwed())->toBeTrue()
            ->and($resolution->amountMinor)->toBe(18000)
            ->and($resolution->source)->toBe('fixed')
            ->and($resolution->inputs)->toBe(['amount' => '180.00']);
    });

    it('refuses a configured amount it cannot read', function (mixed $amount) {
        $resolution = resolveAmount(resolverForm(['amount_source' => 'fixed', 'amount' => $amount]));

        expect($resolution->isRefused())->toBeTrue()
            ->and($resolution->reason)->toBe(PaymentAmountResolver::REASON_CONFIGURATION);
    })->with([['abc'], ['-5'], ['1.005'], [null], [['180']]]);

    it('refuses amounts outside the limits Formy sends', function (string $amount, string $reason) {
        $resolution = resolveAmount(resolverForm(['amount_source' => 'fixed', 'amount' => $amount]));

        expect($resolution->isRefused())->toBeTrue()->and($resolution->reason)->toBe($reason);
    })->with([
        ['0.50', PaymentAmountResolver::REASON_BELOW_MINIMUM],
        ['50000.01', PaymentAmountResolver::REASON_ABOVE_MAXIMUM],
    ]);

    it('owes nothing for a zero price', function () {
        $resolution = resolveAmount(resolverForm(['amount_source' => 'fixed', 'amount' => '0']));

        expect($resolution->outcome)->toBe(AmountResolution::NOTHING)
            ->and($resolution->reason)->toBe(PaymentAmountResolver::REASON_ZERO);
    });

    it('ignores any amount the browser sent for the block', function () {
        $resolution = resolveAmount(
            resolverForm(['amount_source' => 'fixed', 'amount' => '180']),
            ['pay' => ['amount' => 1], 'amount' => '1'],
        );

        expect($resolution->amountMinor)->toBe(18000);
    });
});

describe('option prices', function () {
    it('owes the price of the chosen option, matched by name or by id', function (string $answer, int $minor) {
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'course', 'option_prices' => COURSE_PRICES],
            [courseSelect()],
        );

        expect(resolveAmount($form, ['course' => $answer])->amountMinor)->toBe($minor);
    })->with([
        ['בסיסי', 12000],
        ['מתקדם', 18050],
        ['o-pro', 18050],
    ]);

    it('keeps the price when an option is renamed, because prices follow the option id', function () {
        $field = courseSelect();
        $field['select']['options'][1]['name'] = 'מתקדם פלוס';
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'course', 'option_prices' => COURSE_PRICES],
            [$field],
        );

        expect(resolveAmount($form, ['course' => 'מתקדם פלוס'])->amountMinor)->toBe(18050);
    });

    it('owes nothing for an unpriced option, an "other" answer or no answer', function (mixed $answer) {
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'course', 'option_prices' => COURSE_PRICES],
            [courseSelect()],
        );

        $resolution = resolveAmount($form, $answer === null ? [] : ['course' => $answer]);

        expect($resolution->outcome)->toBe(AmountResolution::NOTHING)
            ->and($resolution->reason)->toBe(PaymentAmountResolver::REASON_ZERO);
    })->with([['שיעור ניסיון'], ['משהו אחר'], [null], ['']]);

    it('adds up a multi-select, counting each option once', function () {
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'course', 'option_prices' => COURSE_PRICES],
            [courseSelect('multi_select')],
        );

        $resolution = resolveAmount($form, ['course' => ['בסיסי', 'o-pro', 'מתקדם', 'שיעור ניסיון']]);

        expect($resolution->amountMinor)->toBe(30050)
            ->and($resolution->inputs['selected'])->toBe([
                ['option_id' => 'o-basic', 'price' => '120.00'],
                ['option_id' => 'o-pro', 'price' => '180.50'],
                ['option_id' => 'o-free', 'price' => '0.00'],
            ]);
    });

    it('takes only the first value of a single select, whatever the browser sends', function () {
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'course', 'option_prices' => COURSE_PRICES],
            [courseSelect()],
        );

        expect(resolveAmount($form, ['course' => ['בסיסי', 'מתקדם']])->amountMinor)->toBe(12000);
    });

    it('refuses when the priced field is missing or is not a choice', function () {
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'name', 'option_prices' => COURSE_PRICES],
            [['id' => 'name', 'name' => 'שם', 'type' => 'text']],
        );

        expect(resolveAmount($form, ['name' => 'בסיסי'])->reason)->toBe(PaymentAmountResolver::REASON_CONFIGURATION);
    });
});

describe('computed', function () {
    it('owes the total the server computes, not the one the browser sent', function () {
        $form = resolverForm(
            ['amount_source' => 'computed', 'amount_field_id' => 'total'],
            [
                ['id' => 'people', 'name' => 'משתתפים', 'type' => 'number'],
                ['id' => 'total', 'name' => 'סך הכול', 'type' => 'computed', 'formula' => '{people} * 95.5'],
            ],
        );

        $resolution = resolveAmount($form, ['people' => 3, 'total' => 1]);

        expect($resolution->amountMinor)->toBe(28650)
            ->and($resolution->inputs)->toBe(['field_id' => 'total', 'value' => '286.50']);
    });

    it('refuses when the total cannot be computed', function () {
        config(['formy.computed_fields' => false]);
        $form = resolverForm(
            ['amount_source' => 'computed', 'amount_field_id' => 'total'],
            [
                ['id' => 'people', 'name' => 'משתתפים', 'type' => 'number'],
                ['id' => 'total', 'name' => 'סך הכול', 'type' => 'computed', 'formula' => '{people} * 95.5'],
            ],
        );

        $resolution = resolveAmount($form, ['people' => 3, 'total' => 286.5]);

        expect($resolution->isRefused())->toBeTrue()
            ->and($resolution->reason)->toBe(PaymentAmountResolver::REASON_UNRESOLVED);
    });

    it('refuses a negative total', function () {
        $form = resolverForm(
            ['amount_source' => 'computed', 'amount_field_id' => 'total'],
            [
                ['id' => 'people', 'name' => 'משתתפים', 'type' => 'number'],
                ['id' => 'total', 'name' => 'סך הכול', 'type' => 'computed', 'formula' => '{people} - 10'],
            ],
        );

        expect(resolveAmount($form, ['people' => 3])->reason)->toBe(PaymentAmountResolver::REASON_UNRESOLVED);
    });
});

describe('the respondent path', function () {
    function hiddenWhenNoCar(): array
    {
        return [
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [[
                        'identifier' => 'car',
                        'value' => [
                            'operator' => 'equals',
                            'property_meta' => ['id' => 'car', 'type' => 'select'],
                            'value' => 'לא',
                        ],
                    ]],
                ],
                'actions' => ['hide-block'],
            ],
        ];
    }

    function carSelect(): array
    {
        return ['id' => 'car', 'name' => 'רכב', 'type' => 'select', 'select' => ['options' => [
            ['id' => 'car-yes', 'name' => 'כן'],
            ['id' => 'car-no', 'name' => 'לא'],
        ]]];
    }

    it('owes nothing when the respondent\'s answers hide the payment', function () {
        $form = resolverForm(['amount_source' => 'fixed', 'amount' => '50', ...hiddenWhenNoCar()], [carSelect()]);

        expect(resolveAmount($form, ['car' => 'לא'])->reason)->toBe(PaymentAmountResolver::REASON_HIDDEN)
            ->and(resolveAmount($form, ['car' => 'כן'])->amountMinor)->toBe(5000);
    });

    it('does not count an option the respondent\'s path hid', function () {
        $course = courseSelect() + ['hidden' => false];
        $course += hiddenWhenNoCar();
        $form = resolverForm(
            ['amount_source' => 'option_prices', 'amount_field_id' => 'course', 'option_prices' => COURSE_PRICES],
            [carSelect(), $course],
        );

        expect(resolveAmount($form, ['car' => 'לא', 'course' => 'מתקדם'])->reason)->toBe(PaymentAmountResolver::REASON_ZERO)
            ->and(resolveAmount($form, ['car' => 'כן', 'course' => 'מתקדם'])->amountMinor)->toBe(18050);
    });
});

it('owes nothing on a form without a payment block', function () {
    $form = new Form();
    $form->properties = [['id' => 'name', 'name' => 'שם', 'type' => 'text']];

    expect(resolveAmount($form)->reason)->toBe(PaymentAmountResolver::REASON_NO_BLOCK);
});

it('refuses a block without a known amount source', function () {
    expect(resolveAmount(resolverForm(['amount_source' => 'tip_jar']))->reason)
        ->toBe(PaymentAmountResolver::REASON_CONFIGURATION);
});
