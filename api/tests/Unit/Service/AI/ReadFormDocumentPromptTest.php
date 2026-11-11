<?php

use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;

/**
 * A read can satisfy the model's schema while having recognised nothing. That
 * was written down as a successful read - charged, and not refundable, because
 * by its own account nothing had gone wrong - and then rendered as a heading
 * with no fields under it. The author saw an empty form, called it a failure,
 * and uploaded the scan again.
 *
 * `hasUsableFields()` decides which reads are that. It has to agree with
 * `toFormPrompt()` exactly: refuse the reads that would render fieldless, and
 * no others.
 */

it('accepts a read that recognised fields', function () {
    expect(ReadFormDocumentPrompt::hasUsableFields([
        'title' => 'Enrolment',
        'fields' => [
            ['label' => 'Full name', 'type' => 'text'],
        ],
    ]))->toBeTrue();
});

it('rejects a read that recognised nothing', function (mixed $document) {
    expect(ReadFormDocumentPrompt::hasUsableFields($document))->toBeFalse();
})->with([
    'no fields key' => [['title' => 'Enrolment']],
    'empty fields' => [['title' => 'Enrolment', 'fields' => []]],
    'fields is not a list' => [['fields' => 'Full name']],
    'blank labels' => [['fields' => [['label' => '', 'type' => 'text']]]],
    'whitespace labels' => [['fields' => [['label' => "  \n ", 'type' => 'text']]]],
    'missing labels' => [['fields' => [['type' => 'text']]]],
    'not an array at all' => ['just a string'],
    'null' => [null],
]);

it('accepts a read where only some fields are usable', function () {
    // `toFormPrompt()` drops the blank one and still renders the other, so this
    // read does produce a usable prompt and must not be refused.
    expect(ReadFormDocumentPrompt::hasUsableFields([
        'fields' => [
            ['label' => '', 'type' => 'text'],
            ['label' => 'Student number', 'type' => 'text'],
        ],
    ]))->toBeTrue();
});

it('agrees with the prompt it renders', function (array $document) {
    $fieldLines = array_filter(
        explode("\n", ReadFormDocumentPrompt::toFormPrompt($document)),
        fn (string $line) => str_starts_with($line, '- ')
    );

    // The contract between the two: anything accepted renders at least one
    // field line, and anything refused would have rendered none.
    expect($fieldLines !== [])
        ->toBe(ReadFormDocumentPrompt::hasUsableFields($document));
})->with([
    'usable' => [['title' => 'Enrolment', 'fields' => [['label' => 'Full name', 'type' => 'text']]]],
    'empty' => [['title' => 'Enrolment', 'fields' => []]],
    'blank labels only' => [['title' => 'Enrolment', 'fields' => [['label' => ' ', 'type' => 'text']]]],
    'partly usable' => [['fields' => [['label' => ' '], ['label' => 'Student number']]]],
]);
