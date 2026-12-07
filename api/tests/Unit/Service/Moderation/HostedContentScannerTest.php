<?php

use App\Service\Moderation\HostedContentScanner;

it('flags a form field that asks for a card number', function () {
    $text = HostedContentScanner::describeForm('טופס הזמנה', [
        ['type' => 'text', 'name' => 'שם מלא'],
        ['type' => 'text', 'name' => 'מספר כרטיס אשראי'],
    ]);

    $hits = HostedContentScanner::matchTerms($text, HostedContentScanner::cardCollectionTerms());

    expect($hits)->not->toBeEmpty();
});

it('flags an english CVV field regardless of case', function () {
    $text = HostedContentScanner::describeForm('Checkout', [
        ['type' => 'text', 'name' => 'CVV'],
    ]);

    $hits = HostedContentScanner::matchTerms($text, HostedContentScanner::cardCollectionTerms());

    expect($hits)->toContain('cvv');
});

it('leaves an ordinary contact form alone', function () {
    $text = HostedContentScanner::describeForm('צור קשר', [
        ['type' => 'text', 'name' => 'שם מלא'],
        ['type' => 'email', 'name' => 'דואר אלקטרוני'],
        ['type' => 'text', 'name' => 'תעודת זהות', 'help' => 'לצורך זיהוי בלבד'],
    ]);

    expect(HostedContentScanner::matchTerms($text, HostedContentScanner::cardCollectionTerms()))->toBeEmpty();
    expect(HostedContentScanner::matchTerms($text, HostedContentScanner::restrictedTradeTerms()))->toBeEmpty();
});

it('reads help text and presentation block copy, not just labels', function () {
    $text = HostedContentScanner::describeForm('טופס', [
        ['type' => 'nf-text', 'content' => '<p>יש להזין <b>מספר כרטיס</b> בשדה הבא</p>'],
    ]);

    expect($text)->toContain('מספר כרטיס')
        ->and($text)->not->toContain('<b>');

    expect(HostedContentScanner::matchTerms($text, HostedContentScanner::cardCollectionTerms()))->not->toBeEmpty();
});

it('detects a card number stored in submission data', function () {
    expect(HostedContentScanner::submissionHoldsCardNumber([
        'a1b2' => 'ישראל ישראלי',
        'c3d4' => '4242 4242 4242 4242',
    ]))->toBeTrue();
});

it('detects a card number nested in a multi-value answer', function () {
    expect(HostedContentScanner::submissionHoldsCardNumber([
        'a1b2' => ['first', '5555555555554444'],
    ]))->toBeTrue();
});

it('does not flag ordinary submission data', function () {
    expect(HostedContentScanner::submissionHoldsCardNumber([
        'a1b2' => 'ישראל ישראלי',
        'c3d4' => '050-1234567',
        'e5f6' => '123456789',
        'g7h8' => ['one', 'two'],
        'i9j0' => null,
        'k1l2' => 42,
    ]))->toBeFalse();
});

it('handles an empty form definition', function () {
    expect(HostedContentScanner::describeForm(null, null))->toBe('');
    expect(HostedContentScanner::matchTerms('', HostedContentScanner::cardCollectionTerms()))->toBeEmpty();
    expect(HostedContentScanner::submissionHoldsCardNumber(null))->toBeFalse();
});

/**
 * The sweep and the submission-time rule have to agree, or the sweep is
 * measuring something other than the control it verifies. `AnswerFormRequest`
 * stopped scanning generated fields because a UUID is the one input shape that
 * reliably produces a false positive; the sweep has to skip them for the same
 * reason, or it reports cardholder data in a submission that holds a reference
 * number.
 */
it('ignores an answer stored under a generated field', function () {
    // A valid v4 UUID whose first sixteen digits are a Luhn-valid Visa PAN.
    $uuid = '46804833-0210-4838-a123-456789abcdef';

    expect(App\Rules\NoPaymentCardNumberRule::contains($uuid))->toBeTrue();

    $data = ['uuid_field' => $uuid, 'name' => 'ישראל ישראלי'];

    expect(App\Service\Moderation\HostedContentScanner::submissionHoldsCardNumber($data))->toBeTrue();
    expect(App\Service\Moderation\HostedContentScanner::submissionHoldsCardNumber($data, ['uuid_field']))->toBeFalse();
});

it('still reports a real card number stored beside a generated field', function () {
    $data = ['uuid_field' => '46804833-0210-4838-a123-456789abcdef', 'note' => '4242 4242 4242 4242'];

    expect(App\Service\Moderation\HostedContentScanner::submissionHoldsCardNumber($data, ['uuid_field']))->toBeTrue();
});

it('reads generated field ids off a form definition', function () {
    $properties = [
        ['id' => 'a', 'type' => 'text', 'generates_uuid' => true],
        ['id' => 'b', 'type' => 'text', 'generates_auto_increment_id' => true],
        ['id' => 'c', 'type' => 'text'],
        ['id' => 'd', 'type' => 'number', 'generates_uuid' => true],
        'not-an-array',
    ];

    expect(App\Service\Moderation\HostedContentScanner::generatedFieldIds($properties))->toBe(['a', 'b']);
    expect(App\Service\Moderation\HostedContentScanner::generatedFieldIds(null))->toBe([]);
});
