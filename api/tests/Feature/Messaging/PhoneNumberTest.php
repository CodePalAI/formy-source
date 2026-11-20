<?php

use App\Services\Messaging\PhoneNumber;

/*
|--------------------------------------------------------------------------
| Phone number parsing
|--------------------------------------------------------------------------
|
| The last step of a signing chain is delivery, so a number rejected here is
| a manager who silently never learns a document is waiting. Israeli users
| write the same mobile half a dozen ways and paste it out of Hebrew documents
| complete with invisible direction marks.
|
| Generous about format, strict about substance. "Substance" is per channel,
| not per number: a landline running WhatsApp Business is a real destination,
| so the number parses and carries an smsCapable flag. Refusing it outright
| locked out businesses whose only published number is their office line.
|
*/

it('accepts the ways an Israeli actually writes a mobile number', function (string $input) {
    $parsed = PhoneNumber::parse($input, 'IL');

    expect($parsed)->not->toBeNull()
        ->and($parsed->e164)->toBe('+972522345678');
})->with([
    '0522345678',
    '052-234-5678',
    '052 234 5678',
    '+972522345678',
    '+972-52-234-5678',
    '972522345678',
    '(052) 234-5678',
]);

it('survives a copy-paste out of a Hebrew document', function () {
    // RTL mark, LTR mark and a non-breaking space, exactly what lands in the
    // clipboard when a number is copied from a Hebrew contract. Invisible in
    // every UI, and libphonenumber will not skip them on its own.
    $pasted = "\u{200F}052\u{200E}-234\u{00A0}5678";

    expect(PhoneNumber::parse($pasted, 'IL')?->e164)->toBe('+972522345678');
});

it('normalises non-ASCII digits', function () {
    // Arabic-Indic digits reach us from Arabic-language keyboards, which are
    // in everyday use in Israel.
    expect(PhoneNumber::parse('٠٥٢٢٣٤٥٦٧٨', 'IL')?->e164)->toBe('+972522345678');
});

it('reads the Hebrew maqaf a Hebrew keyboard types between the groups', function () {
    expect(PhoneNumber::parse("052\u{05BE}234\u{05BE}5678", 'IL')?->e164)->toBe('+972522345678');
});

it('recognises real numbers that are not a usable line type', function (string $input, bool $recognised) {
    expect(PhoneNumber::recognised($input, 'IL'))->toBe($recognised);
})->with([
    'VoIP' => ['077-234-5678', true],
    'landline' => ['03-6100000', true],
    'mobile' => ['0522345678', true],
    'too short' => ['052', false],
    'words' => ['call me', false],
]);

it('accepts a landline but marks it as not SMS capable', function () {
    // A business whose published number is the office line, running WhatsApp
    // Business on it. Refusing the number left them no way to be reached at
    // all; the channel check below is what keeps SMS honest.
    $parsed = PhoneNumber::parse('03-6100000', 'IL');

    expect($parsed)->not->toBeNull()
        ->and($parsed->e164)->toBe('+97236100000')
        ->and($parsed->smsCapable)->toBeFalse();
});

it('normalises the business landline without allowing SMS', function (string $input) {
    $phone = PhoneNumber::parse($input, 'IL');

    expect($phone)->not->toBeNull()
        ->and($phone->e164)->toBe('+97286304506')
        ->and($phone->supportsChannel('whatsapp'))->toBeTrue()
        ->and($phone->supportsChannel('sms'))->toBeFalse();
})->with(['08-6304506', '086304506', '+97286304506']);

it('reports channel support per channel', function () {
    $landline = PhoneNumber::parse('03-6100000', 'IL');
    $mobile = PhoneNumber::parse('052-234-5678', 'IL');

    expect($landline->supportsChannel('whatsapp'))->toBeTrue()
        ->and($landline->supportsChannel('sms'))->toBeFalse()
        ->and($mobile->supportsChannel('whatsapp'))->toBeTrue()
        ->and($mobile->supportsChannel('sms'))->toBeTrue();
});

it('treats an unknown or absent channel as reachability only', function (?string $channel) {
    // Callers that only store a number have no channel yet. They must not be
    // forced to guess one, and must not be handed a false negative.
    expect(PhoneNumber::parse('03-6100000', 'IL')->supportsChannel($channel))->toBeTrue();
})->with([null, '', 'email']);

it('validates for a channel straight from raw input', function () {
    expect(PhoneNumber::isValidForChannel('03-6100000', 'whatsapp', 'IL'))->toBeTrue()
        ->and(PhoneNumber::isValidForChannel('03-6100000', 'sms', 'IL'))->toBeFalse()
        ->and(PhoneNumber::isValidForChannel('052-234-5678', 'sms', 'IL'))->toBeTrue()
        ->and(PhoneNumber::isValidForChannel('not a phone', 'whatsapp', 'IL'))->toBeFalse();
});

it('still refuses numbers no human answers', function (string $input) {
    // Loosening for landlines must not become "accept any parseable number".
    // A premium-rate or pager number is not a person we can reach.
    expect(PhoneNumber::parse($input, 'US'))->toBeNull();
})->with([
    '1-900-555-0199',  // premium rate
]);

it('refuses input that is not a usable number', function (?string $input) {
    expect(PhoneNumber::parse($input, 'IL'))->toBeNull();
})->with([
    null,
    '',
    '   ',
    'not a phone',
    '052123',          // too short
    '05212345678901',  // too long
]);

it('reads a number that carries its own country code regardless of region', function () {
    // A US number typed into an Israeli workspace must not be reinterpreted
    // as Israeli just because that is the default region.
    expect(PhoneNumber::parse('+14155552671', 'IL')?->region)->toBe('US');
});

it('masks the number for logs and audit records', function () {
    // A signing audit trail gets exported and shared in disputes, and a full
    // mobile number is personal data under תיקון 13.
    $masked = PhoneNumber::parse('0522345678', 'IL')->masked();

    expect($masked)->toBe('•••78')
        ->and($masked)->not->toContain('22345');
});

it('formats nationally for display back to the user', function () {
    expect(PhoneNumber::parse('+972522345678', 'IL')->national)->toContain('052');
});
