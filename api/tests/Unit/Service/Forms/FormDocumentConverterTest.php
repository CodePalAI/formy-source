<?php

declare(strict_types=1);

/*
| Formy — turning a read document into a form without asking the model twice.
|
| The single-form flow re-generates: it hands the transcription back to the AI
| and pays for a second call. For an archive migration that is the wrong shape —
| it doubles the bill, doubles the wait, and lets the model reword a document
| the organisation is legally required to reproduce.
|
| These tests hold the two promises that makes: nothing is invented, and nothing
| is lost. A question that reaches the converter reaches the form.
*/

use App\Service\Forms\FormDocumentConverter;

function convertDocument(array $overrides = [], string $fallback = 'file.pdf'): array
{
    return (new FormDocumentConverter())->convert(array_merge([
        'title' => 'בקשה לקצבת ילדים',
        'summary' => 'טופס בקשה לקצבה',
        'notes' => '',
        'fields' => [],
    ], $overrides), $fallback);
}

function documentField(array $overrides = []): array
{
    return array_merge([
        'label' => 'שם מלא',
        'type' => 'text',
        'required' => false,
        'options' => [],
        'help' => '',
    ], $overrides);
}

// --- Naming the form -----------------------------------------------------

it('names the form after the document', function () {
    expect(convertDocument()['title'])->toBe('בקשה לקצבת ילדים');
});

it('falls back to the file name when the document did not name itself', function () {
    $form = convertDocument(['title' => ''], 'בקשה-2024.pdf');

    expect($form['title'])->toBe('בקשה-2024');
});

it('keeps the summary as the form description', function () {
    expect(convertDocument()['description'])->toBe('טופס בקשה לקצבה');
});

it('never leaves a form untitled', function () {
    $form = convertDocument(['title' => '', 'summary' => ''], '');

    expect(trim($form['title']))->not->toBe('');
});

// --- Fields --------------------------------------------------------------

it('keeps the fields in the order they were printed', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'שם']),
        documentField(['label' => 'טלפון', 'type' => 'phone_number']),
        documentField(['label' => 'דוא"ל', 'type' => 'email']),
    ]]);

    expect(array_column($form['properties'], 'name'))->toBe(['שם', 'טלפון', 'דוא"ל']);
});

it('carries the printed type across rather than making everything text', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'תאריך לידה', 'type' => 'date']),
        documentField(['label' => 'חתימה', 'type' => 'signature']),
        documentField(['label' => 'מספר ילדים', 'type' => 'number']),
    ]]);

    expect(array_column($form['properties'], 'type'))->toBe(['date', 'signature', 'number']);
});

it('marks a mandatory field as required', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'ת"ז', 'required' => true]),
        documentField(['label' => 'הערות', 'required' => false]),
    ]]);

    expect($form['properties'][0]['required'])->toBeTrue()
        ->and($form['properties'][1]['required'])->toBeFalse();
});

it('keeps printed instructions as the field help text', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'ת"ז', 'help' => 'יש למלא 9 ספרות']),
    ]]);

    expect($form['properties'][0]['help'])->toBe('יש למלא 9 ספרות');
});

it('gives every field an id of its own', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'שם']),
        documentField(['label' => 'שם']),
    ]]);

    $ids = array_column($form['properties'], 'id');

    expect($ids[0])->not->toBe($ids[1])
        ->and(array_filter($ids))->toHaveCount(2);
});

it('degrades a type it does not recognise instead of passing it on', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'משהו', 'type' => 'hologram']),
    ]]);

    expect($form['properties'][0]['type'])->toBe('text');
});

it('drops a field the reader could not name at all', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => '', 'help' => '']),
        documentField(['label' => 'שם']),
    ]]);

    expect($form['properties'])->toHaveCount(1)
        ->and($form['properties'][0]['name'])->toBe('שם');
});

it('ignores anything in the fields list that is not a field', function () {
    $form = convertDocument(['fields' => ['nonsense', 42, null, documentField()]]);

    expect($form['properties'])->toHaveCount(1);
});

it('survives a document with no fields at all', function () {
    $form = convertDocument(['fields' => []]);

    expect($form['properties'])->toBe([]);
});

// --- Printed choices -----------------------------------------------------

it('rebuilds printed choices as real options', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'מצב משפחתי', 'type' => 'select', 'options' => ['רווק', 'נשוי', 'גרוש']]),
    ]]);

    $block = $form['properties'][0];

    expect($block['type'])->toBe('select')
        ->and(array_column($block['select']['options'], 'name'))->toBe(['רווק', 'נשוי', 'גרוש']);
});

it('shows a short choice list flat rather than hiding it in a dropdown', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'מין', 'type' => 'select', 'options' => ['זכר', 'נקבה']]),
    ]]);

    expect($form['properties'][0]['without_dropdown'])->toBeTrue();
});

it('keeps a long choice list in a dropdown', function () {
    $form = convertDocument(['fields' => [
        documentField([
            'label' => 'עיר',
            'type' => 'select',
            'options' => ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז'],
        ]),
    ]]);

    expect($form['properties'][0]['without_dropdown'])->toBeFalse();
});

it('does not print the same choice twice', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'מצב', 'type' => 'select', 'options' => ['כן', 'כן', 'לא', '  ']]),
    ]]);

    expect(array_column($form['properties'][0]['select']['options'], 'name'))->toBe(['כן', 'לא']);
});

// A choice field with no options is rejected outright by the sanitizer, which
// would delete the question. On a government form that is a question somebody
// is legally required to answer, so it has to survive in some form.
it('keeps a choice question that lost its options, as a text field', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'מצב משפחתי', 'type' => 'select', 'options' => []]),
    ]]);

    expect($form['properties'])->toHaveCount(1)
        ->and($form['properties'][0]['type'])->toBe('text')
        ->and($form['properties'][0]['name'])->toBe('מצב משפחתי');
});

it('handles a multi select the same way', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'שפות', 'type' => 'multi_select', 'options' => ['עברית', 'ערבית']]),
    ]]);

    expect($form['properties'][0]['multi_select']['options'])->toHaveCount(2);
});

// --- Printed prose -------------------------------------------------------

it('keeps printed prose as a text block rather than an input', function () {
    $form = convertDocument(['fields' => [
        documentField([
            'label' => 'הצהרה',
            'type' => 'nf-text',
            'help' => 'אני מצהיר כי כל הפרטים נכונים.',
        ]),
    ]]);

    $block = $form['properties'][0];

    expect($block['type'])->toBe('nf-text')
        ->and($block['content'])->toContain('אני מצהיר כי כל הפרטים נכונים.');
});

it('uses the label as the prose when there is nothing else', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'יש לצרף צילום תעודת זהות', 'type' => 'nf-text', 'help' => '']),
    ]]);

    expect($form['properties'][0]['content'])->toContain('יש לצרף צילום תעודת זהות');
});

it('drops an empty prose block', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => '', 'type' => 'nf-text', 'help' => '   ']),
    ]]);

    expect($form['properties'])->toBe([]);
});

// Prose from a scanned document is not markup, and must not become markup —
// an angle bracket in a legal declaration would otherwise swallow the clause.
it('escapes prose instead of letting it become markup', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'הערה', 'type' => 'nf-text', 'help' => 'ראו סעיף <3> בחוק']),
    ]]);

    expect($form['properties'][0]['content'])->not->toContain('<3>')
        ->and($form['properties'][0]['content'])->toContain('&lt;3&gt;');
});

// --- The shape the rest of the product expects ---------------------------

it('produces blocks the form builder can open, with no leftover handles', function () {
    $form = convertDocument(['fields' => [
        documentField(['label' => 'שם']),
        documentField(['label' => 'מצב', 'type' => 'select', 'options' => ['כן', 'לא']]),
    ]]);

    foreach ($form['properties'] as $block) {
        expect($block)->toHaveKeys(['id', 'name', 'type'])
            ->and($block)->not->toHaveKey('ref')
            ->and($block)->not->toHaveKey('core');
    }
});

it('gives Hebrew labels usable ids rather than empty ones', function () {
    // Hebrew transliterates to nothing, so the ref a block is keyed by has to
    // come from its position instead — and two Hebrew labels must not collide.
    $form = convertDocument(['fields' => [
        documentField(['label' => 'שם']),
        documentField(['label' => 'כתובת']),
        documentField(['label' => 'טלפון']),
    ]]);

    $ids = array_column($form['properties'], 'id');

    expect(array_unique($ids))->toHaveCount(3);
});
