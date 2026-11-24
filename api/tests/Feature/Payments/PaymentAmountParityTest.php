<?php

use App\Models\Forms\Form;
use App\Service\Money\Money;
use App\Service\Payments\PaymentAmountResolver;

/*
|--------------------------------------------------------------------------
| The payment card shows what the server charges
|--------------------------------------------------------------------------
|
| The server's half of the shared fixture. The browser's half is
| client/test/unit/payment-amount-parity.test.ts, which runs the same cases
| through resolvePaymentAmount.js, the display-only mirror.
|
| @see client/test/fixtures/payment-amount-parity.json
|
*/

function paymentAmountParity(): array
{
    return json_decode(
        file_get_contents(__DIR__.'/../../../../client/test/fixtures/payment-amount-parity.json'),
        true,
        flags: JSON_THROW_ON_ERROR,
    );
}

beforeEach(function () {
    $bounds = paymentAmountParity()['bounds'];

    config([
        'formy.computed_fields' => true,
        'payments.cardcom.min_amount' => number_format($bounds['min_minor'] / 100, 2, '.', ''),
        'payments.cardcom.max_amount' => number_format($bounds['max_minor'] / 100, 2, '.', ''),
    ]);
});

it('resolves every shared case as the browser does', function (array $case) {
    $form = new Form();
    $form->id = 0;
    $form->title = 'סדנת קרמיקה';
    $form->properties = [
        ...paymentAmountParity()['properties'],
        ['id' => 'pay', 'name' => 'תשלום', 'type' => 'payment', 'provider' => 'cardcom', 'connection_id' => 'c1', ...$case['block']],
    ];

    $resolution = app(PaymentAmountResolver::class)->resolve($form, $case['answers']);

    $outcome = match (true) {
        $resolution->isOwed() => 'owed',
        $resolution->isRefused() => 'refused',
        default => 'nothing',
    };
    $amountMinor = $resolution->amountMinor
        ?? (isset($resolution->inputs['amount']) && $outcome === 'refused'
            ? Money::toMinor($resolution->inputs['amount'])
            : null);

    expect([
        'outcome' => $outcome,
        'amount_minor' => $amountMinor,
        'reason' => $resolution->reason,
    ])->toBe([
        'outcome' => $case['outcome'],
        'amount_minor' => $case['amount_minor'],
        'reason' => $case['reason'],
    ]);
})->with(function () {
    foreach (paymentAmountParity()['cases'] as $case) {
        yield $case['name'] => [$case];
    }
});
