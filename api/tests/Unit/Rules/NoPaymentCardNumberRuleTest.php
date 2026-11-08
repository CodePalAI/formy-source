<?php

use App\Rules\NoPaymentCardNumberRule;

/**
 * The blocked set uses published scheme test numbers, never real PANs.
 *
 * The allowed set is the more important half. Formy's respondents are Israeli,
 * and this rule sits on every free-text field of every public form — a false
 * positive is not a warning, it is a person who cannot submit a form. The
 * values below are the ones most likely to be mistaken for a card: long
 * Luhn-valid identifiers, barcodes, and numbers people actually type.
 */
$blocked = [
    'bare Visa' => '4242424242424242',
    'Visa in groups of four' => '4242 4242 4242 4242',
    'Visa hyphenated' => '4242-4242-4242-4242',
    'classic Visa test number' => '4111111111111111',
    'Mastercard' => '5555555555554444',
    'Mastercard 2-series' => '2223003122003222',
    'American Express' => '378282246310005',
    'American Express in scheme grouping' => '3782 822463 10005',
    'Discover' => '6011111111111117',
    'Diners Club' => '30569309025904',
    'JCB' => '3530111333300000',
    'inside a Hebrew sentence' => 'מספר הכרטיס שלי הוא 4242 4242 4242 4242, תוקף 12/28',
    'inside rich text markup' => '<p>card: 5555555555554444</p>',
    'written next to its expiry' => '4242 4242 4242 4242 12 28',
];

$allowed = [
    'Israeli ID number' => '123456789',
    'Israeli mobile number' => '0501234567',
    'international phone number' => '+972 50 123 4567',
    'a list of years' => '2024 2025 2026 2027',
    'Visa prefix with a broken check digit' => '4242424242424241',
    'sixteen digits with no issuer prefix' => '1234567890123456',
    'an IMEI, which is Luhn-valid by design' => '490154203237518',
    'an EAN-13 barcode' => '4006381333931',
    'another EAN-13 barcode' => '4901542032375',
    'a millisecond timestamp' => '1755512345678',
    'an invoice reference' => 'INV-2024-0001',
    'a date range' => '01/01/2024 - 31/12/2024',
    'a bank account number' => '12-345-678901',
    'a currency amount' => 'סכום: 1,250.00 ש"ח',
    'an order line' => 'הזמנה מספר 883921 בסך 4,500 שקלים מתאריך 3.4.2026',
    'unrelated numbers in adjacent words' => 'order 4532, total 7551, ref 2345, qty 6789',
    'ordinary Hebrew prose' => 'שלום, אשמח לפרטים נוספים על השירות.',
    'an empty string' => '',
];

it('rejects payment card numbers', function (string $value) {
    $failed = false;
    $fail = function () use (&$failed) {
        $failed = true;
    };

    (new NoPaymentCardNumberRule())->validate('answer', $value, $fail);

    expect($failed)->toBeTrue();
})->with($blocked);

it('accepts values that merely look numeric', function (string $value) {
    $failed = false;
    $fail = function () use (&$failed) {
        $failed = true;
    };

    (new NoPaymentCardNumberRule())->validate('answer', $value, $fail);

    expect($failed)->toBeFalse();
})->with($allowed);

it('scans every answer of an array rather than skipping it whole', function () {
    $failed = false;
    $fail = function () use (&$failed) {
        $failed = true;
    };

    // A multi-select answer is an array, and each element is prose the moment
    // the field accepts free text — which it does once "other" or option
    // creation is switched on. Skipping arrays left the whole of such a field
    // unscanned.
    (new NoPaymentCardNumberRule())->validate('answer', ['תלונה', '4242424242424242'], $fail);

    expect($failed)->toBeTrue();
});

it('passes an array of ordinary answers', function () {
    $failed = false;
    $fail = function () use (&$failed) {
        $failed = true;
    };

    (new NoPaymentCardNumberRule())->validate('answer', ['תלונה', 'בקשת החזר'], $fail);

    expect($failed)->toBeFalse();
});

it('ignores values that are neither scalar nor a list of them', function () {
    $failed = false;
    $fail = function () use (&$failed) {
        $failed = true;
    };

    (new NoPaymentCardNumberRule())->validate('answer', null, $fail);
    (new NoPaymentCardNumberRule())->validate('answer', [new stdClass()], $fail);

    expect($failed)->toBeFalse();
});

it('does not scan inside base64 data URIs', function () {
    $failed = false;
    $fail = function () use (&$failed) {
        $failed = true;
    };

    // A signature or inline image carries a long base64 blob. Digits are rare
    // enough in that alphabet that a run this long is not realistic, but the
    // rule strips data URIs first so the question never arises.
    $value = '<img src="data:image/png;base64,iVBORw0KGgo4242424242424242AAAA">';

    (new NoPaymentCardNumberRule())->validate('answer', $value, $fail);

    expect($failed)->toBeFalse();
});
