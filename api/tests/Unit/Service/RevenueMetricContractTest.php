<?php

use App\Service\Revenue\RevenueMetricContract as Contract;

it('classifies monetary evidence without rounding, stripping negatives or overflowing', function ($input, $shape, $sign, $minor) {
    expect(Contract::amount($input))->toBe(['shape' => $shape, 'sign' => $sign, 'minor_units' => $minor]);
})->with([
    ['11800', 'integer', 1, 11800],
    ['-1000', 'integer', -1, -1000],
    ['-000', 'integer', 0, 0],
    ['00025', 'integer', 1, 25],
    ['25.00', 'decimal_numeric', 1, null],
    ['-0.01', 'decimal_numeric', -1, null],
    ['0.00', 'decimal_numeric', 0, null],
    ['1e3', 'unsupported_numeric', null, null],
    ['n/a', 'malformed', null, null],
    [null, 'malformed', null, null],
    [1.5, 'malformed', null, null],
    [(string) PHP_INT_MAX, 'integer', 1, PHP_INT_MAX],
    [(string) PHP_INT_MIN, 'integer', -1, PHP_INT_MIN],
    ['99999999999999999999999999999', 'out_of_range_integer', 1, null],
    ['-99999999999999999999999999999', 'out_of_range_integer', -1, null],
]);

it('fails closed on arithmetic overflow rather than converting money to floats', function () {
    expect(Contract::add(11800, -1000))->toBe(10800)
        ->and(Contract::add(PHP_INT_MAX, 1))->toBeNull()
        ->and(Contract::add(PHP_INT_MIN, -1))->toBeNull()
        ->and(Contract::add(null, 10))->toBeNull()
        ->and(Contract::subtract(11800, 1800))->toBe(10000)
        ->and(Contract::subtract(0, PHP_INT_MIN))->toBeNull()
        ->and(Contract::subtract(PHP_INT_MIN, 1))->toBeNull();
});

it('keeps transaction currencies without assuming a two-decimal unit', function () {
    expect(Contract::currency('ILS'))->toBe('ILS')
        ->and(Contract::currency('JPY'))->toBe('JPY')
        ->and(Contract::currency('USD'))->toBe('USD')
        ->and(Contract::currency('BAD'))->toBeNull()
        ->and(Contract::currency('ils'))->toBeNull()
        ->and(Contract::currency('private@example.test'))->toBeNull();
});

it('does not turn an unrecorded financial outcome into a measured zero', function () {
    foreach (Contract::unavailableOutcomes() as $outcome) {
        expect($outcome['value'])->toBeNull()
            ->and($outcome['status'])->toBe('unavailable')
            ->and($outcome['reason'])->not->toBeEmpty();
    }
});
