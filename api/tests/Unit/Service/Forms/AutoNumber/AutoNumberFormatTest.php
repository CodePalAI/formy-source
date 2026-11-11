<?php

use App\Service\Forms\AutoNumber\AutoNumberFormat;

/*
 * Pinned to the same fixture as client/lib/forms/auto-number.js
 * (client/test/unit/auto-number.test.ts): the editor previews a number with
 * the client copy, the server issues it with this one, and the two must agree.
 */
function autoNumberParity(): array
{
    return json_decode(
        (string) file_get_contents(__DIR__ . '/../../../../../../client/test/fixtures/auto-number-parity.json'),
        true,
        flags: JSON_THROW_ON_ERROR,
    );
}

it('formats running numbers like the client', function () {
    foreach (autoNumberParity()['format'] as $case) {
        expect(AutoNumberFormat::format($case['prefix'], $case['min_digits'], $case['number']))
            ->toBe($case['expected'], json_encode($case, JSON_UNESCAPED_UNICODE));
    }
});

it('formats a run of numbers like the client', function () {
    foreach (autoNumberParity()['range'] as $case) {
        expect(AutoNumberFormat::range($case['prefix'], $case['min_digits'], $case['from'], $case['to'], $case['locale']))
            ->toBe($case['expected'], json_encode($case, JSON_UNESCAPED_UNICODE));
    }
});

it('accepts and refuses the same prefixes, paddings and numbers as the client', function () {
    $parity = autoNumberParity();

    foreach ($parity['prefix_valid'] as $prefix) {
        expect(AutoNumberFormat::isValidPrefix($prefix))->toBeTrue($prefix);
    }
    foreach ($parity['prefix_invalid'] as $prefix) {
        expect(AutoNumberFormat::isValidPrefix($prefix))->toBeFalse($prefix);
    }
    foreach ($parity['min_digits_valid'] as $minDigits) {
        expect(AutoNumberFormat::isValidMinDigits($minDigits))->toBeTrue(var_export($minDigits, true));
    }
    foreach ($parity['min_digits_invalid'] as $minDigits) {
        expect(AutoNumberFormat::isValidMinDigits($minDigits))->toBeFalse(var_export($minDigits, true));
    }
    foreach ($parity['number_valid'] as $number) {
        expect(AutoNumberFormat::isValidNumber($number))->toBeTrue(var_export($number, true));
    }
    foreach ($parity['number_invalid'] as $number) {
        expect(AutoNumberFormat::isValidNumber($number))->toBeFalse(var_export($number, true));
    }
});

it('reads back only the values its own format produces', function () {
    expect(AutoNumberFormat::parse('2027-', 4, '2027-0044'))->toBe(44)
        ->and(AutoNumberFormat::parse('2027-', 4, '2027-12345'))->toBe(12345)
        // Another padding wrote this one: under 4 digits 44 reads 2027-0044.
        ->and(AutoNumberFormat::parse('2027-', 4, '2027-044'))->toBeNull()
        ->and(AutoNumberFormat::parse('2027-', 4, '2028-0044'))->toBeNull()
        ->and(AutoNumberFormat::parse(null, null, '44'))->toBe(44)
        ->and(AutoNumberFormat::parse(null, null, '044'))->toBeNull()
        ->and(AutoNumberFormat::parse(null, null, '0'))->toBeNull()
        ->and(AutoNumberFormat::parse(null, null, 'abc'))->toBeNull()
        ->and(AutoNumberFormat::parse('R', null, 'R7'))->toBe(7);
});
