<?php

use App\Service\Morning\MorningCurrencyService;
use App\Service\Morning\MorningMoney;
use App\Service\Morning\MorningValueException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
|--------------------------------------------------------------------------
| Money and currency handling
|--------------------------------------------------------------------------
|
| These values become line items on a document that cannot be corrected after
| issuance. Anything ambiguous is rejected rather than guessed at.
|
*/

it('parses plain numeric input to a canonical decimal string', function (mixed $input, string $expected) {
    expect(MorningMoney::parse($input, 'unit_price'))->toBe($expected);
})->with([
    ['100', '100.00'],
    [100, '100.00'],
    ['99.9', '99.90'],
    ['0', '0.00'],
    ['  12.5  ', '12.50'],
    ['1,234.56', '1234.56'],
    ['-8.25', '-8.25'],
    [19.99, '19.99'],
]);

it('rounds half up in both directions rather than truncating', function () {
    // bcmath truncates by default, which systematically under-bills.
    expect(MorningMoney::parse('1.005', 'x'))->toBe('1.01')
        ->and(MorningMoney::parse('1.004', 'x'))->toBe('1.00')
        ->and(MorningMoney::parse('2.675', 'x'))->toBe('2.68')
        ->and(MorningMoney::parse('-1.005', 'x'))->toBe('-1.01')
        ->and(MorningMoney::parse('-1.004', 'x'))->toBe('-1.00');
});

it('rejects values it cannot read unambiguously', function (mixed $input, string $reason) {
    try {
        MorningMoney::parse($input, 'unit_price');
        expect(false)->toBeTrue('Expected ' . var_export($input, true) . ' to be rejected.');
    } catch (MorningValueException $e) {
        expect($e->reason)->toBe($reason)
            ->and($e->field)->toBe('unit_price');
    }
})->with([
    // A lone comma is a decimal comma in Hebrew/European input and a
    // thousands separator in English. Guessing would put a 1000x error on an
    // invoice, so it is refused.
    ['1,5', 'not_numeric'],
    ['₪100', 'not_numeric'],
    ['100 ILS', 'not_numeric'],
    ['abc', 'not_numeric'],
    ['1.2.3', 'not_numeric'],
    ['', 'empty'],
    ['   ', 'empty'],
    [null, 'not_numeric'],
    [[], 'not_numeric'],
    [true, 'not_numeric'],
    ['1e5', 'not_numeric'],
    ['0x10', 'not_numeric'],
]);

it('strips bidirectional marks that Hebrew form input carries', function () {
    expect(MorningMoney::parse("\u{200f}250.50\u{200e}", 'unit_price'))->toBe('250.50');
});

it('enforces positive and non-negative constraints', function () {
    expect(MorningMoney::parsePositive('1', 'quantity'))->toBe('1.00')
        ->and(MorningMoney::parseNonNegative('0', 'unit_price'))->toBe('0.00');

    expect(fn () => MorningMoney::parsePositive('0', 'quantity'))
        ->toThrow(MorningValueException::class);
    expect(fn () => MorningMoney::parsePositive('-1', 'quantity'))
        ->toThrow(MorningValueException::class);

    // Negative amounts belong to credit documents, which V1 does not issue.
    expect(fn () => MorningMoney::parseNonNegative('-0.01', 'unit_price'))
        ->toThrow(MorningValueException::class);
});

it('multiplies without binary float error', function () {
    // The canonical example: 0.1 + 0.2 !== 0.3 in binary floating point.
    expect(MorningMoney::multiply('0.1', '3'))->toBe('0.30')
        ->and(MorningMoney::multiply('19.99', '3'))->toBe('59.97')
        ->and(MorningMoney::multiply('1.005', '1'))->toBe('1.01');
});

it('never emits negative zero, which would destabilize the request hash', function () {
    expect(MorningMoney::round('-0.001'))->toBe('0.00')
        ->and(MorningMoney::multiply('-0.001', '1'))->toBe('0.00');
});

it('refuses to divide by zero', function () {
    expect(fn () => MorningMoney::divide('10', '0'))->toThrow(MorningValueException::class);
});

it('parses exchange rates at higher precision than money', function () {
    expect(MorningMoney::parsePositive('3.671234', 'rate', MorningMoney::RATE_SCALE))
        ->toBe('3.671234');
});

it('builds the supported currency list from the provider feed', function () {
    Cache::flush();
    Http::fake([
        '*currency-exchange*' => Http::response(morningCurrencyBody(['USD', 'EUR'])),
    ]);

    $service = new MorningCurrencyService();

    expect($service->supported())->toBe(['EUR', 'ILS', 'USD'])
        ->and($service->isSupported('usd'))->toBeTrue()
        ->and($service->isSupported('XYZ'))->toBeFalse();

    // Cached on the second read.
    $service->supported();
    Http::assertSentCount(1);
});

it('blocks activation when the currency list cannot be verified', function () {
    Cache::flush();
    Http::fake(fn () => throw new ConnectionException('down'));

    $service = new MorningCurrencyService();

    expect($service->supported())->toBeNull();

    try {
        $service->assertSupported('USD');
        $this->fail('Expected an unverifiable-currency failure.');
    } catch (MorningValueException $e) {
        // Silently assuming the currency is fine would let an admin activate
        // a configuration that Morning will reject at issuance time.
        expect($e->reason)->toBe('currency_unverifiable');
    }
});

it('keeps issuing in shekels while the currency feed is down', function () {
    Cache::flush();
    Http::fake(fn () => throw new ConnectionException('down'));

    // Almost every document this integration issues is an Israeli invoice in
    // shekels. Making the domestic case depend on a third-party rate feed that
    // exists only to convert *away* from the shekel meant one cache miss during
    // an outage silently stopped a customer's entire invoicing.
    expect(fn () => (new MorningCurrencyService())->assertSupported('ILS'))->not->toThrow(MorningValueException::class);
    expect(fn () => (new MorningCurrencyService())->assertSupported('ils'))->not->toThrow(MorningValueException::class);
});

it('falls back to the last known list for display only', function () {
    Cache::flush();
    Http::fake([
        '*currency-exchange*' => Http::response(morningCurrencyBody(['USD'])),
    ]);

    $service = new MorningCurrencyService();
    expect($service->supported())->toBe(['ILS', 'USD']);

    // Provider goes down and the short cache expires.
    $service->flush();
    Http::fake(fn () => throw new ConnectionException('down'));

    expect($service->supportedForDisplay())->toBe(['ILS', 'USD'])
        ->and($service->supported())->toBeNull();

    // …but the stale list must not satisfy the activation gate.
    expect(fn () => $service->assertSupported('USD'))->toThrow(MorningValueException::class);
});

it('rejects an unsupported currency', function () {
    Cache::flush();
    Http::fake([
        '*currency-exchange*' => Http::response(morningCurrencyBody(['USD'])),
    ]);

    try {
        (new MorningCurrencyService())->assertSupported('JPY');
        $this->fail('Expected an unsupported-currency failure.');
    } catch (MorningValueException $e) {
        expect($e->reason)->toBe('currency_unsupported');
    }
});
