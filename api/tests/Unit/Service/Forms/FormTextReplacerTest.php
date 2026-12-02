<?php

declare(strict_types=1);

/*
| Formy — find & replace across the author-visible text of a form.
|
| The prompt for this feature was a government body with ~600 printable forms
| that all say "המוסד לביטוח לאומי" and one day have to say "הביטוח הלאומי".
| These tests hold the two promises that make such a run safe to press: every
| string a reader sees is rewritten, and nothing that is *wiring* — ids, option
| ids, URLs, markup — is touched.
|
| The service is pure, so no database is needed: an unsaved `Form` is enough.
*/

use App\Models\Forms\Form;
use App\Service\Forms\FormTextReplacer;

uses(Tests\TestCase::class);

function replacerForm(array $attributes = []): Form
{
    $form = new Form();
    $form->forceFill(array_merge([
        'title' => 'טופס של המוסד לביטוח לאומי',
        'properties' => [],
    ], $attributes));

    // So `isDirty()` means "this run changed something", not "this object was
    // just built".
    $form->syncOriginal();

    return $form;
}

it('rewrites every form-level string a reader sees', function () {
    $form = replacerForm([
        'title' => 'המוסד לביטוח לאומי — בקשה',
        'submit_button_text' => 'שליחה אל המוסד לביטוח לאומי',
        'submitted_text' => 'תודה, המוסד לביטוח לאומי קיבל את הפנייה',
        'closed_text' => 'הטופס סגור',
    ]);

    $replaced = (new FormTextReplacer())->apply($form, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');

    expect($replaced)->toBe(3)
        ->and($form->title)->toBe('הביטוח הלאומי — בקשה')
        ->and($form->submit_button_text)->toBe('שליחה אל הביטוח הלאומי')
        ->and($form->submitted_text)->toBe('תודה, הביטוח הלאומי קיבל את הפנייה')
        ->and($form->closed_text)->toBe('הטופס סגור');
});

it('leaves urls alone, because a half-rewritten link still looks plausible', function () {
    $form = replacerForm([
        'title' => 'פורמי',
        'redirect_url' => 'https://formy.co.il/פורמי',
        'success_cta_url' => 'https://formy.co.il/thanks',
        'success_cta_text' => 'חזרה אל פורמי',
    ]);

    (new FormTextReplacer())->apply($form, 'פורמי', 'Formy');

    expect($form->redirect_url)->toBe('https://formy.co.il/פורמי')
        ->and($form->success_cta_url)->toBe('https://formy.co.il/thanks')
        ->and($form->success_cta_text)->toBe('חזרה אל Formy');
});

it('rewrites field labels, placeholders and prefills', function () {
    $form = replacerForm([
        'properties' => [[
            'id' => 'abc',
            'type' => 'text',
            'name' => 'שם מלא — המוסד לביטוח לאומי',
            'placeholder' => 'כפי שמופיע בתיק המוסד לביטוח לאומי',
            'prefill' => 'המוסד לביטוח לאומי',
        ]],
    ]);

    $replaced = (new FormTextReplacer())->apply($form, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');
    $property = $form->properties[0];

    expect($replaced)->toBe(4) // three field strings plus the title
        ->and($property['name'])->toBe('שם מלא — הביטוח הלאומי')
        ->and($property['placeholder'])->toBe('כפי שמופיע בתיק הביטוח הלאומי')
        ->and($property['prefill'])->toBe('הביטוח הלאומי')
        ->and($property['id'])->toBe('abc');
});

it('never lets a match land inside markup', function () {
    $form = replacerForm([
        'title' => 'ללא התאמה',
        'properties' => [[
            'id' => 'abc',
            'type' => 'nf-text',
            'name' => 'הסבר',
            'content' => '<a href="https://example.com/nioi" class="nioi" data-x="nioi">nioi כאן</a>',
        ]],
    ]);

    $replaced = (new FormTextReplacer())->apply($form, 'nioi', 'btl');

    expect($replaced)->toBe(1)
        ->and($form->properties[0]['content'])
        ->toBe('<a href="https://example.com/nioi" class="nioi" data-x="nioi">btl כאן</a>');
});

it('rewrites option labels but not option ids', function () {
    $form = replacerForm([
        'title' => 'ללא התאמה',
        'properties' => [[
            'id' => 'abc',
            'type' => 'select',
            'name' => 'סניף',
            'select' => [
                'options' => [
                    ['name' => 'סניף המוסד לביטוח לאומי חיפה', 'id' => 'המוסד לביטוח לאומי-1'],
                    ['name' => 'סניף המוסד לביטוח לאומי תל אביב', 'id' => 'opt-2'],
                ],
            ],
        ]],
    ]);

    $replaced = (new FormTextReplacer())->apply($form, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');
    $options = $form->properties[0]['select']['options'];

    expect($replaced)->toBe(2)
        ->and($options[0]['name'])->toBe('סניף הביטוח הלאומי חיפה')
        ->and($options[0]['id'])->toBe('המוסד לביטוח לאומי-1')
        ->and($options[1]['name'])->toBe('סניף הביטוח הלאומי תל אביב');
});

it('reports nothing to do when the phrase is absent, so no version slot is burned', function () {
    $form = replacerForm(['title' => 'טופס רגיל']);
    $before = $form->title;

    $replacer = new FormTextReplacer();
    $scan = $replacer->scan($form, 'המוסד לביטוח לאומי');
    $replaced = $replacer->apply($form, 'המוסד לביטוח לאומי', 'הביטוח הלאומי');

    expect($scan['matches'])->toBe(0)
        ->and($scan['snippets'])->toBe([])
        ->and($replaced)->toBe(0)
        ->and($form->title)->toBe($before)
        ->and($form->isDirty())->toBeFalse();
});

it('honours case sensitivity in both directions', function () {
    $replacer = new FormTextReplacer();

    $sensitive = replacerForm(['title' => 'Bituach Leumi and BITUACH LEUMI']);
    expect($replacer->apply($sensitive, 'Bituach Leumi', 'BTL'))->toBe(1)
        ->and($sensitive->title)->toBe('BTL and BITUACH LEUMI');

    $insensitive = replacerForm(['title' => 'Bituach Leumi and BITUACH LEUMI']);
    expect($replacer->apply($insensitive, 'bituach leumi', 'BTL', false))->toBe(2)
        ->and($insensitive->title)->toBe('BTL and BTL');
});

it('treats the search as literal text, never as a regular expression', function () {
    $form = replacerForm(['title' => 'סעיף 3.1 (א) לחוק']);

    $replaced = (new FormTextReplacer())->apply($form, '3.1 (א)', '4.2 (ב)');

    expect($replaced)->toBe(1)->and($form->title)->toBe('סעיף 4.2 (ב) לחוק');
});

it('keeps dollars and backslashes in the replacement literal', function () {
    $form = replacerForm(['title' => 'מחיר: AMOUNT']);

    (new FormTextReplacer())->apply($form, 'AMOUNT', '10$ \\ 20$');

    expect($form->title)->toBe('מחיר: 10$ \\ 20$');
});

it('accepts an empty replacement as a deletion', function () {
    $form = replacerForm(['title' => 'טופס — טיוטה']);

    $replaced = (new FormTextReplacer())->apply($form, ' — טיוטה', '');

    expect($replaced)->toBe(1)->and($form->title)->toBe('טופס');
});

it('counts every match exactly while sampling only a few snippets', function () {
    $form = replacerForm([
        'title' => 'נתח נתח נתח',
        'properties' => [[
            'id' => 'abc',
            'type' => 'text',
            'name' => 'נתח',
            'placeholder' => 'נתח',
        ]],
    ]);

    $scan = (new FormTextReplacer())->scan($form, 'נתח', true, 2);

    expect($scan['matches'])->toBe(5)->and($scan['snippets'])->toHaveCount(2);
});

it('labels snippets with the field an editor will recognise', function () {
    $form = replacerForm([
        'title' => 'ללא התאמה',
        'properties' => [[
            'id' => 'abc',
            'type' => 'text',
            'name' => 'מספר תיק',
            'placeholder' => 'תיק המוסד לביטוח לאומי',
        ]],
    ]);

    $scan = (new FormTextReplacer())->scan($form, 'המוסד לביטוח לאומי');

    expect($scan['snippets'][0]['field'])->toBe('מספר תיק.placeholder')
        ->and($scan['snippets'][0]['match'])->toBe('המוסד לביטוח לאומי');
});

it('cuts hebrew snippets on character boundaries, so the json survives', function () {
    $long = str_repeat('שלום עולם ', 20);
    $form = replacerForm(['title' => $long . 'המוסד לביטוח לאומי' . $long]);

    $scan = (new FormTextReplacer())->scan($form, 'המוסד לביטוח לאומי');
    $snippet = $scan['snippets'][0];

    expect(mb_check_encoding($snippet['before'], 'UTF-8'))->toBeTrue()
        ->and(mb_check_encoding($snippet['after'], 'UTF-8'))->toBeTrue()
        ->and(json_encode($snippet))->not->toBeFalse()
        ->and($snippet['before'])->toStartWith('…')
        ->and($snippet['after'])->toEndWith('…');
});

it('does not read field types that only look like they carry options', function () {
    $form = replacerForm([
        'title' => 'ללא התאמה',
        'properties' => [[
            'id' => 'abc',
            'type' => 'text',
            'name' => 'שדה',
            'text' => ['options' => [['name' => 'המוסד לביטוח לאומי', 'id' => 'x']]],
        ]],
    ]);

    expect((new FormTextReplacer())->scan($form, 'המוסד לביטוח לאומי')['matches'])->toBe(0);
});
