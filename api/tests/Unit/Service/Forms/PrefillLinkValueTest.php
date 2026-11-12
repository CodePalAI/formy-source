<?php

use App\Service\Forms\PrefillLinkValue;
use App\Service\Forms\PrefillUrl;
use Carbon\CarbonImmutable;

/*
 * A personal link has to come out exactly as the share tab's "מילוי מראש
 * ב-URL" writes one — `URLSearchParams` in `FormUrlPrefill.vue` — and carry
 * values in exactly the shape the public form reads and the server accepts.
 */

it('writes a link character for character as URLSearchParams does', function () {
    // Each expectation is what `new URLSearchParams([[k, v]]).toString()`
    // produces in a browser for the same pair.
    expect(PrefillUrl::encode('חבילה 2'))->toBe('%D7%97%D7%91%D7%99%D7%9C%D7%94+2')
        ->and(PrefillUrl::encode('a*b-c._d~'))->toBe('a*b-c._d%7E')
        ->and(PrefillUrl::encode('x+y&z=w'))->toBe('x%2By%26z%3Dw')
        ->and(PrefillUrl::encode('2026-09-01T09:30:00+03:00'))->toBe('2026-09-01T09%3A30%3A00%2B03%3A00')
        ->and(PrefillUrl::encode("שורה\nשנייה"))->toBe('%D7%A9%D7%95%D7%A8%D7%94%0A%D7%A9%D7%A0%D7%99%D7%99%D7%94')
        ->and(PrefillUrl::encode('services[]'))->toBe('services%5B%5D');

    expect(PrefillUrl::build('https://formy.co.il/forms/intake', [['package', 'חבילה 2'], ['services[]', 'SEO'], ['services[]', 'PPC']]))
        ->toBe('https://formy.co.il/forms/intake?package=%D7%97%D7%91%D7%99%D7%9C%D7%94+2&services%5B%5D=SEO&services%5B%5D=PPC')
        ->and(PrefillUrl::build('https://formy.co.il/forms/intake', []))->toBe('https://formy.co.il/forms/intake');
});

function choiceField(string $type = 'select', array $extra = []): array
{
    return array_replace([
        'id' => 'package', 'type' => $type, 'name' => 'חבילה',
        $type => ['options' => [
            ['id' => 'p1', 'name' => 'חבילה 1'],
            ['id' => 'p2', 'name' => 'חבילה 2'],
            ['id' => 'p3', 'name' => 'חבילת פרימיום'],
        ]],
    ], $extra);
}

it('writes a choice as the option label, reading a loose value only when it means one option', function (string $given, string $label) {
    $resolved = PrefillLinkValue::resolve(choiceField(), [$given]);

    expect($resolved['ok'])->toBeTrue()
        ->and($resolved['params'])->toBe([['package', $label]]);
})->with([
    'exact' => ['חבילה 2', 'חבילה 2'],
    'by option id' => ['p1', 'חבילה 1'],
    'spacing and punctuation' => ['  חבילה-2 ', 'חבילה 2'],
    'a bare number' => ['2', 'חבילה 2'],
    'a distinctive word' => ['פרימיום', 'חבילת פרימיום'],
]);

it('refuses a choice it cannot pin to one option, naming the options', function () {
    $missing = PrefillLinkValue::resolve(choiceField(), ['חבילה 5']);
    $several = PrefillLinkValue::resolve(choiceField(), ['חבילה']);

    expect($missing)->toMatchArray([
        'ok' => false, 'reason' => PrefillLinkValue::INVALID_OPTION, 'value' => 'חבילה 5',
        'options' => ['חבילה 1', 'חבילה 2', 'חבילת פרימיום'],
    ])->and($several)->toMatchArray([
        'ok' => false, 'reason' => PrefillLinkValue::AMBIGUOUS_OPTION, 'options' => ['חבילה 1', 'חבילה 2'],
    ]);
});

it('refuses rather than picks when an id and a label point at different options', function () {
    $months = ['id' => 'term', 'type' => 'select', 'select' => ['options' => [
        ['id' => '1', 'name' => '3 חודשים'],
        ['id' => '2', 'name' => '6 חודשים'],
        ['id' => '3', 'name' => '12 חודשים'],
    ]]];

    expect(PrefillLinkValue::resolve($months, ['3']))->toMatchArray([
        'ok' => false, 'reason' => PrefillLinkValue::AMBIGUOUS_OPTION, 'options' => ['3 חודשים', '12 חודשים'],
    ])->and(PrefillLinkValue::resolve($months, ['6'])['params'])->toBe([['term', '6 חודשים']]);
});

it('does not read a value that says more than an option as that option', function () {
    $plans = ['id' => 'plan', 'type' => 'select', 'select' => ['options' => [['id' => 'a', 'name' => 'בסיס'], ['id' => 'b', 'name' => 'פרימיום']]]];
    $answer = ['id' => 'sure', 'type' => 'select', 'select' => ['options' => [['id' => 'y', 'name' => 'כן'], ['id' => 'n', 'name' => 'לא']]]];

    expect(PrefillLinkValue::resolve($plans, ['פרימיום פלוס'])['reason'])->toBe(PrefillLinkValue::INVALID_OPTION)
        ->and(PrefillLinkValue::resolve($answer, ['לא בטוח'])['reason'])->toBe(PrefillLinkValue::INVALID_OPTION);
});

it('lets a choice that takes free typing carry an unlisted answer', function () {
    expect(PrefillLinkValue::resolve(choiceField('select', ['allow_other' => true]), ['חבילה אישית'])['params'])
        ->toBe([['package', 'חבילה אישית']]);
});

it('repeats a multiple-choice field under its [] key and holds its maximum', function () {
    $field = choiceField('multi_select', ['max_selection' => 2]);

    expect(PrefillLinkValue::resolve($field, ['חבילה 1', 'פרימיום'])['params'])
        ->toBe([['package[]', 'חבילה 1'], ['package[]', 'חבילת פרימיום']])
        ->and(PrefillLinkValue::resolve($field, ['1', '2', 'פרימיום'])['reason'])->toBe(PrefillLinkValue::INVALID_VALUE);
});

it('writes a price the way a number field reads it, inside its bounds', function () {
    $price = ['id' => 'price', 'type' => 'number', 'name' => 'מחיר', 'min_value' => 0, 'max_value' => 50000];

    expect(PrefillLinkValue::resolve($price, ['13,000 ₪'])['params'])->toBe([['price', '13000']])
        ->and(PrefillLinkValue::resolve($price, ['₪ 8,500.50'])['params'])->toBe([['price', '8500.50']])
        ->and(PrefillLinkValue::resolve($price, ['13000 ש"ח'])['params'])->toBe([['price', '13000']])
        ->and(PrefillLinkValue::resolve($price, ['הרבה'])['reason'])->toBe(PrefillLinkValue::INVALID_VALUE)
        ->and(PrefillLinkValue::resolve($price, ['90000'])['reason'])->toBe(PrefillLinkValue::INVALID_VALUE);
});

it('writes dates, times and ranges in the documented shapes', function () {
    $today = CarbonImmutable::create(2026, 10, 15, 12, 0, 0, PrefillLinkValue::TIMEZONE);
    $date = ['id' => 'start', 'type' => 'date', 'name' => 'תאריך התחלה'];

    expect(PrefillLinkValue::resolve($date, ['2026-11-01'], $today)['params'])->toBe([['start', '2026-11-01']])
        ->and(PrefillLinkValue::resolve($date, ['1/11/2026'], $today)['params'])->toBe([['start', '2026-11-01']])
        ->and(PrefillLinkValue::resolve($date, ['1/11/2026'], $today)['display'])->toBe('01/11/2026')
        ->and(PrefillLinkValue::resolve($date + ['with_time' => true], ['2026-09-01T09:30'], $today)['params'])
            ->toBe([['start', '2026-09-01T09:30:00+03:00']])
        ->and(PrefillLinkValue::resolve($date + ['with_time' => true], ['2026-12-01T09:30'], $today)['params'])
            ->toBe([['start', '2026-12-01T09:30:00+02:00']])
        ->and(PrefillLinkValue::resolve($date + ['with_time' => true], ['2026-12-01'], $today)['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve($date + ['time_only' => true], ['9:05'], $today)['params'])->toBe([['start', '09:05']])
        ->and(PrefillLinkValue::resolve($date + ['date_range' => true], ['2026-11-01', '2026-11-05'], $today)['params'])
            ->toBe([['start[]', '2026-11-01'], ['start[]', '2026-11-05']])
        ->and(PrefillLinkValue::resolve($date + ['date_range' => true], ['2026-11-05', '2026-11-01'], $today)['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve($date, ['31/02/2026'], $today)['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve($date + ['disable_past_dates' => true], ['2026-10-14'], $today)['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve($date + ['disable_past_dates' => true], ['2026-10-15'], $today)['ok'])->toBeTrue()
        ->and(PrefillLinkValue::resolve($date + ['disable_future_dates' => true], ['2026-10-16'], $today)['ok'])->toBeFalse();
});

it('writes a phone number the way the phone input stores it', function () {
    $phone = ['id' => 'phone', 'type' => 'phone_number', 'name' => 'טלפון'];

    expect(PrefillLinkValue::resolve($phone, ['050-1234567'])['params'])->toBe([['phone', 'IL+972501234567']])
        ->and(PrefillLinkValue::resolve($phone, ['+44 20 7946 0958'])['params'])->toBe([['phone', 'GB+442079460958']])
        ->and(PrefillLinkValue::resolve($phone, ['12'])['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve($phone + ['use_simple_text_input' => true], ['050-1234567'])['params'])
            ->toBe([['phone', '050-1234567']]);
});

it('writes a checkbox as true or false, and refuses anything else', function () {
    $box = ['id' => 'consent', 'type' => 'checkbox', 'name' => 'אישור'];

    expect(PrefillLinkValue::resolve($box, ['כן'])['params'])->toBe([['consent', 'true']])
        ->and(PrefillLinkValue::resolve($box, ['false'])['params'])->toBe([['consent', 'false']])
        ->and(PrefillLinkValue::resolve($box, ['אולי'])['ok'])->toBeFalse();
});

it('holds text, email, address and scale answers to the rules the submission is held to', function () {
    expect(PrefillLinkValue::resolve(['id' => 't', 'type' => 'text', 'max_char_limit' => 5], ['ארוך מדי'])['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve(['id' => 'e', 'type' => 'email'], ['dana@example.com'])['ok'])->toBeTrue()
        ->and(PrefillLinkValue::resolve(['id' => 'e', 'type' => 'email'], ['dana@'])['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve(['id' => 'u', 'type' => 'url'], ['example.co.il/page'])['ok'])->toBeTrue()
        ->and(PrefillLinkValue::resolve(['id' => 'r', 'type' => 'rating', 'rating_max_value' => 5], ['6'])['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve(['id' => 's', 'type' => 'slider'], ['15'])['ok'])->toBeTrue()
        ->and(PrefillLinkValue::resolve(['id' => 's', 'type' => 'slider'], ['13'])['ok'])->toBeFalse()
        ->and(PrefillLinkValue::resolve(['id' => 'm', 'type' => 'text', 'multi_lines' => true], ["שורה\nשנייה"])['params'])
            ->toBe([['m', "שורה\nשנייה"]]);
});

it('refuses two different answers for a field that holds one', function () {
    expect(PrefillLinkValue::resolve(['id' => 'price', 'type' => 'number'], ['8000', '13000'])['reason'])
        ->toBe(PrefillLinkValue::INVALID_VALUE)
        ->and(PrefillLinkValue::resolve(['id' => 'price', 'type' => 'number'], ['8000', '8000'])['params'])
        ->toBe([['price', '8000']]);
});

it('refuses every field a link cannot fill', function (array $field) {
    expect(PrefillLinkValue::unsupported($field))->toBeTrue()
        ->and(PrefillLinkValue::resolve($field, ['ערך'])['reason'])->toBe(PrefillLinkValue::UNSUPPORTED);
})->with([
    'signature' => [['id' => 'f', 'type' => 'signature']],
    'files' => [['id' => 'f', 'type' => 'files']],
    'payment' => [['id' => 'f', 'type' => 'payment']],
    'matrix' => [['id' => 'f', 'type' => 'matrix']],
    'repeater' => [['id' => 'f', 'type' => 'repeater']],
    'computed' => [['id' => 'f', 'type' => 'computed']],
    'layout' => [['id' => 'f', 'type' => 'nf-text']],
    'generated id' => [['id' => 'f', 'type' => 'text', 'generates_uuid' => true]],
    'upload by url' => [['id' => 'f', 'type' => 'url', 'file_upload' => true]],
    'pdf only' => [['id' => 'f', 'type' => 'text', 'pdf_display_mode' => 'pdf_only']],
]);

it('never puts a payment card number in a link', function () {
    expect(PrefillLinkValue::resolve(['id' => 'n', 'type' => 'text'], ['4111 1111 1111 1111'])['reason'])
        ->toBe(PrefillLinkValue::CARD_NUMBER);
});

it('flags an identity number so the owner is told it travels in the link', function () {
    expect(PrefillLinkValue::resolve(['id' => 'n', 'type' => 'text', 'name' => 'מספר לקוח'], ['123456782'])['sensitive'])->toBeTrue()
        ->and(PrefillLinkValue::resolve(['id' => 'n', 'type' => 'text', 'name' => 'ת.ז'], ['1234'])['sensitive'])->toBeTrue()
        ->and(PrefillLinkValue::resolve(['id' => 'n', 'type' => 'number', 'name' => 'מחיר'], ['123456789'])['sensitive'])->toBeFalse()
        ->and(PrefillLinkValue::resolve(['id' => 'n', 'type' => 'text', 'name' => 'תזונה'], ['טבעונית'])['sensitive'])->toBeFalse();
});
