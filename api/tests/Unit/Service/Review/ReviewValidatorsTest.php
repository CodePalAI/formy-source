<?php

use App\Service\Review\ReviewValidators;

uses(\Tests\TestCase::class);

/**
 * What the proposal review never leaves to a model: ID numbers, mobiles,
 * dates and ages — and the privacy guards every model answer passes through.
 */
it('grades Israeli ID numbers by length and check digit', function () {
    expect(ReviewValidators::israeliId('123456782')['status'])->toBe('ok')
        ->and(ReviewValidators::israeliId('123456789')['status'])->toBe('checksum')
        ->and(ReviewValidators::israeliId('12345678')['status'])->toBe('length')
        ->and(ReviewValidators::israeliId('')['status'])->toBe('missing')
        ->and(ReviewValidators::israeliId(' 12-345-6782 ')['status'])->toBe('ok')
        ->and(ReviewValidators::israeliId('1234-5678-2')['status'])->toBe('ok');
});

it('reads extra leading zeros as padding, never missing digits as fine', function () {
    // A tenth box filled with a zero is padding; an eight-digit ID is incomplete.
    expect(ReviewValidators::israeliId('0123456782')['status'])->toBe('ok')
        ->and(ReviewValidators::israeliId('0123456782')['digits'])->toBe('123456782')
        ->and(ReviewValidators::israeliId('1123456782')['status'])->toBe('length')
        ->and(ReviewValidators::israeliId('23456782')['status'])->toBe('length');
});

it('masks and hashes IDs without keeping them', function () {
    expect(ReviewValidators::maskId('123456782'))->toBe('•••••6782')
        ->and(ReviewValidators::maskId(null))->toBeNull()
        ->and(ReviewValidators::idHash('123456782'))->toBe(ReviewValidators::idHash('0123456782'))
        ->and(ReviewValidators::idHash('123456782'))->not->toContain('123456782');
});

it('knows an Israeli mobile', function () {
    expect(ReviewValidators::mobile('050-1234567'))->toBe('ok')
        ->and(ReviewValidators::mobile('+972 50 123 4567'))->toBe('ok')
        ->and(ReviewValidators::mobile('03-1234567'))->toBe('invalid')
        ->and(ReviewValidators::mobile(''))->toBe('missing');
});

it('parses day-first dates and computes ages at signing', function () {
    $birth = ReviewValidators::parseDate('5/11/1993');
    expect($birth?->toDateString())->toBe('1993-11-05')
        ->and(ReviewValidators::parseDate('31/02/2020'))->toBeNull()
        ->and(ReviewValidators::parseDate('01/MM/YYYY'))->toBeNull()
        ->and(ReviewValidators::ageAt($birth, ReviewValidators::parseDate('14/06/2026')))->toBe(32)
        ->and(ReviewValidators::ageAt(ReviewValidators::parseDate('28/5/2026'), ReviewValidators::parseDate('14/6/2026')))->toBe(0);
});

it('redacts anything shaped like a card number, and nothing else', function () {
    expect(ReviewValidators::redactCards('מספר 4580123412341234 מולא'))->toBe('מספר ' . ReviewValidators::CARD_REDACTED . ' מולא')
        ->and(ReviewValidators::redactCards('כרטיס 4580 1234 1234 1234'))->toBe('כרטיס ' . ReviewValidators::CARD_REDACTED)
        ->and(ReviewValidators::redactCards('ת"ז 123456782, נייד 0501234567, 14/06/2026'))->toBe('ת"ז 123456782, נייד 0501234567, 14/06/2026')
        ->and(ReviewValidators::redactDeep(['a' => ['t' => '4580123412341234']])['a']['t'])->toBe(ReviewValidators::CARD_REDACTED);
});

it('takes a name as the pair one reading gave, and shows a whole name written in one field once', function () {
    $people = \App\Service\Review\ReviewPeople::merge([
        1 => [['role' => 'מועמד ראשי', 'first_name' => null, 'last_name' => 'ישראל ישראלי', 'id_number' => null, 'birth_date' => null, 'mobile' => null]],
        2 => [['role' => 'מועמד ראשי', 'first_name' => 'ישראל', 'last_name' => 'ישראלי', 'id_number' => null, 'birth_date' => null, 'mobile' => null]],
        3 => [['role' => 'מועמד ראשי', 'first_name' => 'תמר', 'last_name' => null, 'id_number' => null, 'birth_date' => null, 'mobile' => null]],
    ]);
    $person = array_values($people)[0];

    expect(\App\Service\Review\ReviewPeople::name($person))->toBe('ישראל ישראלי')
        ->and(\App\Service\Review\ReviewPeople::name(['first_name' => 'ישראל', 'last_name' => 'ישראל ישראלי']))->toBe('ישראל ישראלי')
        ->and(\App\Service\Review\ReviewPeople::name(['first_name' => 'דנה', 'last_name' => 'כהן']))->toBe('דנה כהן');
});
