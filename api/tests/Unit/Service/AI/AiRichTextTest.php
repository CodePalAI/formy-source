<?php

use App\Service\AI\AiRichText;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatNotificationEditor;
use App\Service\AI\FormChat\FormChatSettingsEditor;
use App\Service\AI\FormChat\FormChatValueCoercer;
use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;

function aiRichTextFixture(): array
{
    return json_decode(
        file_get_contents(dirname(__DIR__, 5) . '/client/test/fixtures/ai-rich-text.json'),
        true,
        512,
        JSON_THROW_ON_ERROR,
    );
}

it('renders the reported Hebrew numbered pipe table without changing its values', function () {
    $fixture = aiRichTextFixture();

    expect(AiRichText::toHtml($fixture['markdown']))->toBe($fixture['html']);
});

it('renders Markdown using structured HTML rather than literal formatting markers', function () {
    $html = AiRichText::toHtml("### Heading\n\n**Bold** and *italic* and ~~removed~~ with `code`.\nNext line\n\n- First\n- Second\n\n1. One\n2. Two\n\n> Quoted\n\n```js\nconst x = 1;\n```");

    expect($html)->toContain('<h3>Heading</h3>', '<strong>Bold</strong>', '<em>italic</em>', '<s>removed</s>',
        '<code>code</code>', "<br />\nNext line", '<ul>', '<ol>', '<li>Second</li>', '<blockquote>', '<pre><code>')
        ->not->toContain('**', '~~', '```');
});

it('keeps standard GFM tables including escaped pipes and inline formatting', function () {
    $html = AiRichText::toHtml("| Item | Notes |\n| --- | ---: |\n| **Lamp** | A \\| B |");

    expect($html)->toContain('<table>', '<th>Item</th>', '<strong>Lamp</strong>', 'A | B')
        ->and(substr_count($html, '<td'))->toBe(2);
});

it('repairs a missing table separator only when the columns are consistent', function () {
    expect(AiRichText::toHtml("Item | Quantity | Price\nLamp | 8 | 160"))->toContain('<table>', '<td>8</td>')
        ->and(AiRichText::toHtml("Item | Quantity | Price\nLamp | 8"))->not->toContain('<table>')
        ->and(AiRichText::toHtml("A | B\nC | D"))->not->toContain('<table>');
});

it('does not repair pipe syntax inside code or existing HTML', function (string $input) {
    $html = AiRichText::toHtml($input);

    expect($html)->not->toContain('<table>')
        ->toContain('Item | Quantity | Price', 'Lamp | 8 | 160');
})->with([
    "```text\nItem | Quantity | Price\nLamp | 8 | 160\n```",
    "    Item | Quantity | Price\n    Lamp | 8 | 160",
    "<pre>Item | Quantity | Price\nLamp | 8 | 160</pre>",
]);

it('preserves plain text and empty values without introducing markup', function (string $value) {
    expect(AiRichText::toHtml($value))->toBe($value);
})->with(['', '   ', 'שלום עולם', 'Keep this wording exactly. ', '⟪=⟫']);

it('does not reformat chat preservation markers even in incomplete HTML or multiline copy', function () {
    foreach ([
        FormChatEditPrompt::UNCHANGED_MARKER,
        '<p>Long text ' . FormChatEditPrompt::ABRIDGED_MARKER,
        "First line\nSecond line " . FormChatEditPrompt::ABRIDGED_MARKER,
    ] as $value) {
        expect(AiRichText::toHtml($value))->toBe($value);
    }
});

it('preserves existing HTML and field mentions while formatting mixed Markdown', function () {
    $html = '<h2>Existing title</h2><p><strong>Keep this.</strong></p>';
    expect(AiRichText::toHtml($html))->toBe($html);

    $mixed = AiRichText::toHtml('**Hello** <span mention="true" mention-field-id="field-id" mention-field-name="שם">שם</span>');
    expect($mixed)->toContain('<strong>Hello</strong>', 'mention-field-id="field-id"', 'mention-field-name="שם"');
});

it('is idempotent so chat comparisons and subsequent saves agree', function (string $value) {
    $html = AiRichText::toHtml($value);
    expect(AiRichText::toHtml($html))->toBe($html);
})->with([
    '# Title',
    "First\nSecond\n\n**Third**",
    '[Example](https://example.com)',
    "<h2>Title</h2><p>Body</p>",
    "| Item | Qty |\n| --- | --- |\n| Lamp | 8 |",
    '\# Literal heading',
    '\*Literal emphasis\*',
    '\[Literal link](https://example.com)',
]);

it('strips executable HTML and unsafe Markdown links before returning preview content', function () {
    $html = AiRichText::toHtml("**Safe** <img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n[Bad](javascript:alert%281%29)\n\n<table onclick=\"alert(1)\"><tr><td>Kept</td></tr></table>");

    expect($html)->toContain('<strong>Safe</strong>', '<table>', '<td>Kept</td>')
        ->not->toContain('<script', '<img', 'onerror', 'onclick', 'javascript:');
});

it('normalizes only controls that actually accept rich text', function () {
    $markdown = '**Literal**';
    $form = (new FormBlueprintSanitizer())->sanitize([
        'title' => $markdown,
        'submit_button_text' => $markdown,
        'submitted_text' => '**Thanks**',
        'closed_text' => '**Closed**',
        'max_submissions_reached_text' => '**Full**',
        'properties' => [
            ['type' => 'nf-text', 'name' => $markdown, 'content' => '**Introduction**'],
            ['type' => 'text', 'core' => ['name' => $markdown, 'help' => '**Help**', 'placeholder' => $markdown, 'prefill' => $markdown]],
            ['type' => 'rich_text', 'core' => ['name' => 'Answer', 'help' => '**Help**', 'prefill' => '**Default**']],
            ['type' => 'select', 'name' => 'Choice', 'select' => ['options' => [['id' => 'x', 'name' => $markdown]]]],
            ['type' => 'nf-code', 'name' => 'Code', 'content' => '<div>**Literal**</div>'],
            ['type' => 'computed', 'name' => 'Total', 'formula' => '2 * 3'],
        ],
    ]);

    expect($form['properties'][0]['content'])->toContain('<strong>Introduction</strong>')
        ->and($form['properties'][0]['name'])->toBe($markdown)
        ->and($form['properties'][1]['help'])->toContain('<strong>Help</strong>')
        ->and($form['properties'][1]['name'])->toBe($markdown)
        ->and($form['properties'][1]['placeholder'])->toBe($markdown)
        ->and($form['properties'][1]['prefill'])->toBe($markdown)
        ->and($form['properties'][2]['prefill'])->toContain('<strong>Default</strong>')
        ->and($form['properties'][3]['select']['options'][0]['name'])->toBe($markdown)
        ->and($form['properties'][4]['content'])->toBe('<div>**Literal**</div>')
        ->and($form['properties'][5]['formula'])->toBe('2 * 3')
        ->and($form['title'])->toBe($markdown)
        ->and($form['submit_button_text'])->toBe($markdown)
        ->and($form['submitted_text'])->toContain('<strong>Thanks</strong>')
        ->and($form['closed_text'])->toContain('<strong>Closed</strong>')
        ->and($form['max_submissions_reached_text'])->toContain('<strong>Full</strong>');
});

it('formats help within a generated repeatable group without formatting its plain defaults', function () {
    $form = (new FormBlueprintSanitizer())->sanitize([
        'properties' => [[
            'type' => 'repeater', 'name' => 'Items', 'help' => '**Group help**',
            'repeater' => ['fields' => [[
                'type' => 'text', 'name' => 'Item', 'help' => '**Child help**', 'prefill' => '**Literal**',
            ]]],
        ]],
    ]);

    expect($form['properties'][0]['help'])->toContain('<strong>Group help</strong>')
        ->and($form['properties'][0]['repeater']['fields'][0]['help'])->toContain('<strong>Child help</strong>')
        ->and($form['properties'][0]['repeater']['fields'][0]['prefill'])->toBe('**Literal**');
});

it('formats rich text on both full-form and append-only generation paths', function () {
    $fixture = aiRichTextFixture();
    $blocks = [
        ['type' => 'nf-text', 'core' => ['name' => 'הצעת מחיר'], 'content' => $fixture['markdown']],
        ['type' => 'email', 'core' => ['ref' => 'email', 'name' => 'דוא"ל', 'help' => '**כתובת למשלוח**']],
        ['type' => 'rich_text', 'core' => ['name' => 'הערות', 'prefill' => '**הערה חשובה**']],
    ];
    $formPrompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $formPrompt->params = [];
    $fieldsPrompt = (new ReflectionClass(GenerateFormFieldsPrompt::class))->newInstanceWithoutConstructor();
    $fieldsPrompt->params = [];
    $fieldsPrompt->existingFields = [];

    $generated = $formPrompt->processOutput([
        'title' => 'הצעת מחיר', 'properties' => $blocks, 'submitted_text' => '**תודה**',
        'notifications' => [
            'owner_notification' => ['subject' => 'פנייה חדשה', 'email_content' => '**התקבלה פנייה**'],
            'respondent_confirmation' => [
                'email_field_ref' => 'email', 'subject' => 'תודה', 'email_content' => '**הפנייה התקבלה**',
            ],
        ],
    ]);
    $fields = $fieldsPrompt->processOutput(['properties' => $blocks]);

    foreach ([$generated['properties'], $fields] as $properties) {
        expect($properties[0]['content'])->toBe($fixture['html'])
            ->and($properties[1]['help'])->toContain('<strong>כתובת למשלוח</strong>')
            ->and($properties[2]['prefill'])->toContain('<strong>הערה חשובה</strong>');
    }
    expect($generated['submitted_text'])->toContain('<strong>תודה</strong>')
        ->and($generated['notifications']['owner_notification']['email_content'])->toContain('<strong>התקבלה פנייה</strong>')
        ->and($generated['notifications']['respondent_confirmation']['email_content'])->toContain('<strong>הפנייה התקבלה</strong>');
});

it('accepts Markdown chat changes as applied rather than rejecting their HTML representation', function (string $type, string $key) {
    $fixture = aiRichTextFixture();
    $before = [
        ['id' => 'edited', 'type' => $type, 'name' => 'שדה', $key => '<p>ישן</p>', 'placeholder' => '**Literal**'],
        ['id' => 'untouched', 'type' => 'nf-text', 'name' => 'לא לשנות', 'content' => '**Literal**'],
    ];
    $operation = [
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => [$key],
        'block' => ['type' => $type, 'core' => ['name' => 'שדה'], $key => $fixture['markdown']],
    ];
    $result = (new FormChatEditor())->apply($before, [$operation]);

    expect($result['properties'][0][$key])->toBe($fixture['html'])
        ->and($result['properties'][0]['id'])->toBe('edited')
        ->and($result['properties'][0]['placeholder'])->toBe('**Literal**')
        ->and($result['properties'][1])->toBe($before[1])
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['outcomes'][0]['changed_keys'])->toBe([$key]);
})->with([['nf-text', 'content'], ['text', 'help'], ['rich_text', 'prefill']]);

it('does not normalize undeclared rich-text keys on a partial chat edit', function () {
    $before = [['id' => 'same', 'type' => 'nf-text', 'name' => 'Original', 'content' => '**Literal**']];
    $result = (new FormChatEditor())->apply($before, [[
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['name'],
        'block' => ['type' => 'nf-text', 'name' => 'New', 'content' => 'Ignored'],
    ]]);

    expect($result['properties'][0])->toBe(array_replace($before[0], ['name' => 'New']));
});

it('formats a chat-edited success message and recognizes equivalent HTML as unchanged', function () {
    $fixture = aiRichTextFixture();
    $operation = ['action' => 'set_success_page', 'submitted_text' => $fixture['markdown']];
    $editor = new FormChatSettingsEditor();
    $result = $editor->apply(['submitted_text' => '<p>Old message</p>'], [$operation]);

    expect($result['settings'])->toBe(['submitted_text' => $fixture['html']])
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['outcomes'][0]['changed_keys'])->toBe(['submitted_text']);

    $repeated = $editor->apply($result['settings'], [$operation]);
    expect($repeated['settings'])->toBe([])
        ->and($repeated['outcomes'][0]['status'])->toBe('no_change');
});

it('measures chat rich-text limits after Markdown conversion without formatting plain settings', function () {
    $rich = ['kind' => 'rich', 'max' => 4];
    $plain = ['kind' => 'text', 'max' => 20];

    expect(FormChatValueCoercer::coerce('**שלום**', $rich))->toBe(['<p><strong>שלום</strong></p>'])
        ->and(FormChatValueCoercer::coerce('**שלום!**', $rich))->toBeFalse()
        ->and(FormChatValueCoercer::coerce('**שלום**', $plain))->toBe(['**שלום**'])
        ->and(FormChatValueCoercer::coerce('', $rich + ['nullable' => true]))->toBe([null])
        ->and(FormChatValueCoercer::coerce('', $rich))->toBeFalse();
});

it('formats chat notification bodies but preserves their plain subjects', function (string $action) {
    $fixture = aiRichTextFixture();
    $result = (new FormChatNotificationEditor())->resolve(
        [[
            'action' => $action, 'email_field' => 'b1',
            'subject' => '**Literal subject**', 'email_content' => $fixture['markdown'],
        ]],
        ['b1' => 'email-id'],
        ['email-id' => ['id' => 'email-id', 'type' => 'email', 'name' => 'Email']],
    );

    expect($result['outcomes'])->toBe([])
        ->and($result['intents'])->toHaveCount(1)
        ->and($result['intents'][0]['settings']['email_content'])->toBe($fixture['html'])
        ->and($result['intents'][0]['settings']['subject'])->toBe('**Literal subject**');
})->with(['set_owner_notification', 'set_respondent_confirmation']);

it('formats a chat-added block and does not report a change for equivalent existing HTML', function () {
    $fixture = aiRichTextFixture();
    $editor = new FormChatEditor();
    $added = $editor->apply([], [[
        'action' => 'add', 'after_ref' => null,
        'block' => ['type' => 'nf-text', 'name' => 'הצעת מחיר', 'content' => $fixture['markdown']],
    ]]);
    expect($added['properties'][0]['content'])->toBe($fixture['html'])
        ->and($added['outcomes'][0]['status'])->toBe('applied');

    $repeated = $editor->apply($added['properties'], [[
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['content'],
        'block' => ['type' => 'nf-text', 'content' => $fixture['markdown']],
    ]]);
    expect($repeated['properties'])->toBe($added['properties'])
        ->and($repeated['outcomes'][0]['status'])->toBe('no_change');
});
