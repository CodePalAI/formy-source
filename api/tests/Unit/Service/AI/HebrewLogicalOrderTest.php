<?php

use App\Service\AI\HebrewLogicalOrder;

/**
 * A scan is read by looking at it, and a Hebrew page shows text the bidi
 * algorithm has already mirrored and reordered. The model transcribes the words
 * correctly and the punctuation as drawn, so a power of attorney came back
 * reading `הנני)נו(` and carrying fields labelled `.2` - and because the form
 * then mirrors those brackets a second time on display, the author saw a
 * contract with its parentheses genuinely inside out.
 *
 * These are the two artefacts, and - just as importantly - the strings that
 * look like them and must be left alone.
 */

it('turns brackets transcribed by shape back into the ones the document uses', function () {
    expect(HebrewLogicalOrder::repair('הנני)נו( מסכים )מים( כי כל אחד ממרשי)נו( הנ"ל'))
        ->toBe('הנני(נו) מסכים (מים) כי כל אחד ממרשי(נו) הנ"ל');
});

it('repairs square brackets and a numbered item in the same label', function () {
    expect(HebrewLogicalOrder::repair('במקרה של קטין ]שם הקטין ות.ז.[: .1'))
        ->toBe('במקרה של קטין [שם הקטין ות.ז.]: 1.');
});

it('puts a numbered item back in front of its full stop', function () {
    // A clause number is transcribed as a bare `.2`, with no Hebrew left in it
    // to recognise - it is repaired because it came off the same Hebrew page.
    expect(HebrewLogicalOrder::repair('.2'))->toBe('2.');
    expect(HebrewLogicalOrder::repair(')1('))->toBe('(1)');
    expect(HebrewLogicalOrder::repair('ולראיה באתי )נו( על החתום ב'))
        ->toBe('ולראיה באתי (נו) על החתום ב');
});

it('leaves brackets that already read correctly', function (string $text) {
    expect(HebrewLogicalOrder::repair($text))->toBe($text);
})->with([
    'one pair' => ['שלום (עולם)'],
    'two pairs' => ['הנני(נו) מסכים (מים)'],
    'nested' => ['סעיף (א (1) ב) בלבד'],
]);

it('leaves a bracket sequence it cannot account for', function (string $text) {
    // Flipping these would be a guess, and a guess in a legal document is worse
    // than the artefact it is trying to fix.
    expect(HebrewLogicalOrder::repair($text))->toBe($text);
})->with([
    'a stray closer' => ['סעיף א) בלבד'],
    'a stray opener' => ['סעיף (א בלבד'],
    'mirrored and correct in one string' => ['(תקין) וגם הנני)נו('],
]);

it('leaves numbers that are not list markers', function (string $text) {
    expect(HebrewLogicalOrder::repair($text))->toBe($text);
})->with([
    'a decimal' => ['סכום של 0.5 שקלים'],
    'a version' => ['גרסה 1.2 של הטופס'],
    'an abbreviation' => ['ת.ז. של המבקש'],
    'a full stop then a number' => ['סוף המשפט. 3 ימים לאחר מכן'],
    'a long run of digits' => ['מספר .123456'],
]);

it('leaves text with no Hebrew in it', function (string $text) {
    // The read also returns field types and English notes, and a bracket in
    // those was never mirrored to begin with.
    expect(HebrewLogicalOrder::repair($text))->toBe($text);
})->with([
    'a field type' => ['nf-text'],
    'another field type' => ['multi_select'],
    'english with brackets' => ['Signature (required)'],
    'english read backwards' => ['Section )a( only'],
    'a decimal on its own' => ['0.5'],
    'empty' => [''],
]);

it('drops directional marks the model invented', function () {
    // Nothing on a photographed page can produce one of these; a label carrying
    // them is a label that breaks search and export for no visible reason.
    expect(HebrewLogicalOrder::repair("\u{200F}שם מלא\u{200E}"))->toBe('שם מלא');
});

it('changes nothing on a second pass', function (string $text) {
    $once = HebrewLogicalOrder::repair($text);

    expect(HebrewLogicalOrder::repair($once))->toBe($once);
})->with([
    'mirrored brackets' => ['הנני)נו( מסכים )מים('],
    'a numbered item' => ['במקרה של קטין ]שם הקטין ות.ז.[: .1'],
    'already correct' => ['שלום (עולם) 1. סעיף'],
]);

it('repairs a whole read without touching its field types', function () {
    $repaired = HebrewLogicalOrder::repairAll([
        'title' => 'יפוי-כח',
        'summary' => 'טופס למתן ייפוי כוח )לעורך דין(',
        'notes' => '',
        'fields' => [
            [
                'label' => '.2',
                'type' => 'text',
                'required' => false,
                'options' => [],
                'help' => '',
            ],
            [
                'label' => 'הנני)נו( מסכים',
                'type' => 'nf-text',
                'required' => false,
                'options' => ['כן )מסכים(', 'לא'],
                'help' => 'ולראיה באתי )נו( על החתום',
            ],
        ],
    ]);

    expect($repaired['summary'])->toBe('טופס למתן ייפוי כוח (לעורך דין)')
        ->and($repaired['fields'][0]['label'])->toBe('2.')
        ->and($repaired['fields'][0]['type'])->toBe('text')
        ->and($repaired['fields'][1]['label'])->toBe('הנני(נו) מסכים')
        ->and($repaired['fields'][1]['type'])->toBe('nf-text')
        ->and($repaired['fields'][1]['required'])->toBeFalse()
        ->and($repaired['fields'][1]['options'])->toBe(['כן (מסכים)', 'לא'])
        ->and($repaired['fields'][1]['help'])->toBe('ולראיה באתי (נו) על החתום');
});
