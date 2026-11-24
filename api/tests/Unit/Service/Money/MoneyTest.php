<?php

use App\Service\Money\Money;
use App\Service\Money\MoneyValueException;

it('parses untrusted input to a canonical decimal string', function (mixed $input, string $expected) {
    expect(Money::parse($input, 'amount'))->toBe($expected);
})->with([
    ['100', '100.00'],
    [100, '100.00'],
    ['99.9', '99.90'],
    ['0', '0.00'],
    ['  12.5  ', '12.50'],
    ['1,234.56', '1234.56'],
    ['-8.25', '-8.25'],
    [19.99, '19.99'],
    ["\u{200f}180\u{200e}", '180.00'],
    ['0.005', '0.01'],
    ['-0.004', '0.00'],
]);

it('refuses anything ambiguous rather than guessing', function (mixed $input, string $reason) {
    expect(fn () => Money::parse($input, 'amount'))
        ->toThrow(fn (MoneyValueException $e) => expect([$e->field, $e->reason])->toBe(['amount', $reason]));
})->with([
    ['', 'empty'],
    ['   ', 'empty'],
    ['1,5', 'not_numeric'],
    ['12a', 'not_numeric'],
    ['1e3', 'not_numeric'],
    [null, 'not_numeric'],
    [[], 'not_numeric'],
    [true, 'not_numeric'],
    [INF, 'not_numeric'],
    [NAN, 'not_numeric'],
]);

it('enforces sign constraints', function () {
    expect(fn () => Money::parsePositive('0', 'amount'))->toThrow(MoneyValueException::class)
        ->and(fn () => Money::parseNonNegative('-1', 'amount'))->toThrow(MoneyValueException::class)
        ->and(Money::parsePositive('0.01', 'amount'))->toBe('0.01')
        ->and(Money::parseNonNegative('0', 'amount'))->toBe('0.00');
});

it('converts between decimals and agorot exactly', function () {
    expect(Money::toMinor('180.00'))->toBe(18000)
        ->and(Money::toMinor('0.1'))->toBe(10)
        ->and(Money::toMinor('49999.995'))->toBe(5000000)
        ->and(Money::fromMinor(18050))->toBe('180.50')
        ->and(Money::fromMinor(1))->toBe('0.01')
        ->and(Money::toMinor(Money::fromMinor(123456789)))->toBe(123456789);
});

it('adds without float drift', function () {
    expect(Money::add('0.1', '0.2'))->toBe('0.30')
        ->and(Money::equals(Money::add('0.1', '0.2'), '0.3'))->toBeTrue();
});

it('formats shekels the way an Israeli owner reads them', function () {
    expect(Money::formatIls(18000))->toBe('₪180')
        ->and(Money::formatIls(125050))->toBe('₪1,250.50')
        ->and(Money::formatIls(5))->toBe('₪0.05')
        ->and(Money::formatIls(-2000))->toBe('-₪20');
});
