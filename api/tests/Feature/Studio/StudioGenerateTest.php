<?php

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\Studio\StudioTemplate;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * R2: a new form from the organisation's template and a Hebrew conversation.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->generated = [];

    StudioFakes::engine([
        'generate' => function (Request $request) {
            $this->generated[] = $request->data();

            return [
                'engine_version' => '0.1.0',
                'docx_b64' => base64_encode(DocumentFixtures::docx('טופס חדש')),
                'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
                'page_count' => 1,
                'previews' => [['page' => 1, 'png_b64' => base64_encode(StudioFakes::png())]],
            ];
        },
    ]);

    $this->edits = [];
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => isset($call->schema['properties']['ops'])
        ? (array_shift($this->edits) ?? throw new RuntimeException('no scripted edit'))
        : [
        'reply_he' => 'הכנתי טופס בקשה לעבודה נוספת עם פרטי העובד והחתימות.',
        'spec' => [
            'title' => 'בקשה לאישור עבודה נוספת',
            'to' => 'אגף משאבי אנוש',
            'from' => null,
            'intro' => null,
            'sections' => [[
                'n' => 1,
                'title' => 'פרטי העובד',
                'rows' => [
                    [
                        ['type' => 'text', 'label' => 'שם משפחה', 'options' => [], 'check_digit' => null, 'width' => null],
                        ['type' => 'id_number', 'label' => 'מספר זהות', 'options' => [], 'check_digit' => true, 'width' => null],
                    ],
                    [
                        ['type' => 'choice', 'label' => 'מעמד', 'options' => ['קבוע', 'חוזה'], 'check_digit' => null, 'width' => 'half'],
                        ['type' => 'barcode', 'label' => 'שדה לא נתמך', 'options' => ['x'], 'check_digit' => null, 'width' => null],
                    ],
                ],
            ]],
            'declaration' => null,
            'signatures' => [['role' => 'המבקש'], ['role' => 'ממונה ישיר']],
            'form_code' => '9001',
            'version_label' => '10.2026',
        ],
    ]);

    [$this->user, $this->workspace] = StudioFakes::actingMember();
    StudioFakes::btlProfile($this->workspace);
    Artisan::call('studio:template', ['workspace' => $this->workspace->id]);
    $this->template = StudioTemplate::forWorkspace($this->workspace)->firstOrFail();
});

it('seeds the default template once, settings only', function () {
    expect($this->template->is_default)->toBeTrue()
        ->and($this->template->settings['org_name'])->toBe('הביטוח הלאומי')
        ->and($this->template->settings['form_code_prefix'])->toBe('בל/')
        ->and($this->template->base_docx_path)->toBeNull();

    Artisan::call('studio:template', ['workspace' => $this->workspace->id]);
    expect(StudioTemplate::forWorkspace($this->workspace)->count())->toBe(1);

    $this->getJson(route('studio.templates.index', $this->workspace))
        ->assertOk()
        ->assertJsonPath('data.0.id', $this->template->id)
        ->assertJsonPath('data.0.is_default', true);
});

it('turns a conversation into a form in the template, with a live preview', function () {
    $response = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה לאישור עבודה נוספת לעובדים']],
    ])->assertOk();

    expect($response->json('reply_he'))->toBe('הכנתי טופס בקשה לעבודה נוספת עם פרטי העובד והחתימות.')
        ->and($response->json('status'))->toBe('ready')
        ->and($response->json('spec.form_code'))->toBe('בל/9001')
        ->and($response->json('spec.sections.0.rows.1.1.type'))->toBe('text')
        ->and($response->json('spec.sections.0.rows.1.1.options'))->toBe([])
        ->and($response->json('spec.sections.0.rows.0.1.check_digit'))->toBeTrue()
        ->and($response->json('pages.0.url'))->toContain('/studio-files')
        ->and($response->json('docx_url'))->toContain('/studio-files')
        ->and($response->json('pdf_url'))->toContain('/studio-files');

    expect($this->generated[0]['spec']['template']['org_name'])->toBe('הביטוח הלאומי')
        ->and($this->generated[0]['spec']['title'])->toBe('בקשה לאישור עבודה נוספת');

    $form = StudioGeneratedForm::find($response->json('generated_form_id'));
    expect($form->chat)->toHaveCount(2)
        ->and($form->chat[1]['role'])->toBe('assistant')
        ->and($form->llm_trace['turns'])->toHaveCount(1);
});

it('uses the engine\'s standard declaration unless the template sets its own', function () {
    $first = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס']],
    ])->assertOk();
    expect($first->json('spec.declaration'))->toBe('default');

    $this->template->forceFill(['settings' => array_merge($this->template->settings, ['declaration' => 'הצהרה של הארגון', 'logo_alt_he' => 'סמל'])])->save();

    $second = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס']],
    ])->assertOk();
    expect($second->json('spec.declaration'))->toBe('הצהרה של הארגון')
        // The emblem the profile names, with the template's own alt text.
        ->and(end($this->generated)['spec']['template'])->toMatchArray(['logo' => \App\Service\Studio\StudioAssets::NEW_LOGO, 'logo_alt' => 'סמל'])
        ->and(end($this->generated)['spec']['template'])->not->toHaveKey('logo_path');
});

it('renders a new form for another organisation with nothing of the demo organisation\'s: every template key said, no name, prefix, notes, boxes or emblem', function () {
    $other = $this->createUserWorkspace($this->user);
    StudioFakes::grant($other);
    $templates = $this->getJson(route('studio.templates.index', $other))->assertOk()->json('data');
    expect($templates)->toHaveCount(1)
        ->and($templates[0])->toMatchArray(['name' => trans('studio.template.generic_name', [], 'he'), 'is_default' => true]);

    $this->postJson(route('studio.generate', $other), [
        'template_id' => $templates[0]['id'],
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה לעבודה נוספת']],
    ])->assertOk();
    $sent = end($this->generated);

    expect($sent['spec']['template'])->toMatchArray([
        'org_name' => '', 'administration_lines' => [], 'footer_note' => '', 'gender_note' => '',
        'form_code_prefix' => '', 'scan_box' => false, 'receipt_stamp' => false, 'logo' => false,
    ])
        // A bare form number is printed as one, never under another organisation's prefix.
        ->and($sent['spec']['form_code'])->toBe('טופס 9001')
        ->and(json_encode($sent, JSON_UNESCAPED_UNICODE))->not->toContain('ביטוח')->not->toContain('בל/')->not->toContain('המוסד');
    // A second look at the templates makes no second one.
    $this->getJson(route('studio.templates.index', $other))->assertOk()->assertJsonCount(1, 'data');
});

function editOp(array $fields): array
{
    return array_merge(['op' => null, 'section' => null, 'field' => null, 'after' => null, 'same_row' => null, 'title' => null, 'rows' => null,
        'new_field' => null, 'changes' => null, 'key' => null, 'value' => null, 'roles' => null], $fields);
}

it('changes the form on the next turn by ops: what was not asked stays as it was, and code says what changed', function () {
    $first = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
    ])->assertOk();
    $id = $first->json('generated_form_id');
    $before = $first->json('spec');

    StudioFakes::engine(['generate' => function (Request $request) {
        $this->generated[] = $request->data();

        return ['engine_version' => '0.5.2', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס')), 'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
            'page_count' => 1, 'previews' => [], 'warnings' => ["unknown field type 'barcode'; rendered as text"]];
    }]);
    $this->edits[] = ['question_he' => null, 'ops' => [editOp([
        'op' => 'add_section', 'title' => 'פרטי בנק', 'after' => 's1',
        'rows' => [[['type' => 'text', 'label' => 'שם הבנק', 'options' => [], 'check_digit' => null, 'width' => 'half'], ['type' => 'number', 'label' => 'מספר חשבון', 'options' => [], 'check_digit' => null, 'width' => 'half']]],
    ])]];

    $second = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'generated_form_id' => $id,
        'messages' => [
            ['role' => 'user', 'content' => 'טופס בקשה'],
            ['role' => 'assistant', 'content' => 'הכנתי'],
            ['role' => 'user', 'content' => 'הוסיפו סעיף פרטי בנק'],
        ],
    ])->assertOk()->assertJsonPath('generated_form_id', $id);

    $after = $second->json('spec');
    $edit = $this->calls[1];

    expect($second->json('reply_he'))->toBe('הוספנו סעיף 2 "פרטי בנק" (2 שדות). שאר הטופס לא השתנה.')
        ->and($after['sections'][0])->toBe($before['sections'][0])
        ->and(array_column($after['sections'], 'title'))->toBe(['פרטי העובד', 'פרטי בנק'])
        ->and(array_diff_key($after, ['sections' => true]))->toBe(array_diff_key($before, ['sections' => true]))
        // The model saw the form with its ids and the latest message, and was asked for ops.
        ->and($edit->userText())->toContain('"id":"s1"')->toContain('הוסיפו סעיף פרטי בנק')
        ->and($edit->schema['required'])->toBe(['ops', 'question_he'])
        ->and(end($this->generated)['spec']['sections'][1]['title'])->toBe('פרטי בנק')
        // What the engine could not render as asked reaches the client.
        ->and($second->json('warnings'))->toBe(["unknown field type 'barcode'; rendered as text"])
        ->and(StudioGeneratedForm::find($id)->llm_trace['turns'][1]['kind'])->toBe('ops');

    // A question instead of a change: nothing renders, the form and its files stay.
    $this->edits[] = ['question_he' => 'לאיזה סעיף להוסיף את השדה?', 'ops' => []];
    $renders = count($this->generated);
    $third = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'generated_form_id' => $id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה'], ['role' => 'assistant', 'content' => 'הכנתי'], ['role' => 'user', 'content' => 'הוסיפו שדה']],
    ])->assertOk();

    expect($third->json('reply_he'))->toBe('לאיזה סעיף להוסיף את השדה?')
        ->and($third->json('spec'))->toBe($after)
        ->and($third->json('status'))->toBe('ready')
        ->and($third->json('docx_url'))->toContain('/studio-files')
        ->and(count($this->generated))->toBe($renders);
});

it('saves the form to the library as a linked DOCX and PDF pair', function () {
    $id = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
    ])->json('generated_form_id');

    $response = $this->postJson(route('studio.generated.save', [$this->workspace, $id]))->assertCreated();

    $docx = StudioDocument::find($response->json('document.id'));
    expect($docx->format)->toBe('docx')
        ->and($docx->title)->toBe('בקשה לאישור עבודה נוספת')
        ->and($docx->paired_document_id)->toBe($response->json('paired_document.id'))
        ->and(StudioDocument::find($docx->paired_document_id)->format)->toBe('pdf')
        ->and(StudioGeneratedForm::find($id)->document_id)->toBe($docx->id)
        // Saving is not a turn: the revision the client holds stays good for its next follow-up.
        ->and(StudioGeneratedForm::find($id)->revision)->toBe(1);

    $this->edits[] = ['question_he' => 'מה להוסיף?', 'ops' => []];
    $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'generated_form_id' => $id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה'], ['role' => 'assistant', 'content' => 'הכנתי'], ['role' => 'user', 'content' => 'הוסיפו שדה']],
        'turn_id' => (string) Str::uuid(),
        'base_revision' => 1,
    ])->assertOk()->assertJsonPath('revision', 2);
});

it('still answers with the spec when the engine cannot render yet', function () {
    StudioFakes::engine(['generate' => fn () => \Illuminate\Support\Facades\Http::response([
        'error' => ['code' => 'not_implemented', 'message' => 'later', 'message_he' => 'עוד לא זמין', 'status' => 501],
    ], 501)]);

    $response = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
    ])->assertOk();

    expect($response->json('status'))->toBe('failed')
        ->and($response->json('error'))->toBe('עוד לא זמין')
        ->and($response->json('spec.title'))->toBe('בקשה לאישור עבודה נוספת')
        ->and($response->json('pages'))->toBe([])
        ->and($response->json('docx_url'))->toBeNull();

    $this->postJson(route('studio.generated.save', [$this->workspace, $response->json('generated_form_id')]))->assertStatus(409);
});

it('carries where the engine drew each section with the pages it drew them on, bounded, each in its place, and none with a rendering that failed', function () {
    $sectioned = function (Request $request) {
        $this->generated[] = $request->data();

        return ['engine_version' => '0.5.3.14', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס')), 'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
            'page_count' => 1, 'previews' => [['page' => 1, 'png_b64' => base64_encode(StudioFakes::png())]],
            'sections' => [
                ['id' => 's1', 'n' => 1, 'title' => 'פרטי העובד', 'boxes' => [
                    ['page' => 1, 'x' => 0.0714, 'y' => 0.2046, 'w' => 0.8571, 'h' => 0.1542],
                    // A second box on that page, and one on a page the rendering does not have: dropped.
                    ['page' => 1, 'x' => 0.1, 'y' => 0.5, 'w' => 0.2, 'h' => 0.1],
                    ['page' => 3, 'x' => 0.1, 'y' => 0.1, 'w' => 0.2, 'h' => 0.1],
                ]],
                // No id; a title too long; a box past the page's edge, cut at it.
                ['n' => 2, 'title' => str_repeat('א', 200), 'boxes' => [['page' => 1, 'x' => 0.5, 'y' => 0.9, 'w' => 0.8, 'h' => 0.3]]],
                // One the engine could not draw: its place kept, so every later one is matched where it is.
                'not a section',
                // An id that is no text, no number; a box off the page, and one whose page is text: no box.
                ['id' => 7, 'title' => 'חתימות', 'boxes' => [['page' => 1, 'x' => 1.2, 'y' => 0.1, 'w' => 0.1, 'h' => 0.1], ['page' => '1', 'x' => 0.1, 'y' => 0.1, 'w' => 0.1, 'h' => 0.1]]],
                // A section printed unnumbered, and an id an earlier entry has: kept in its place, the id the first's.
                ['id' => 's5', 'n' => null, 'title' => 'הערות', 'boxes' => [['page' => 1, 'x' => 0.1, 'y' => 0.6, 'w' => 0.8, 'h' => 0.1]]],
                ['id' => 's1', 'n' => 6, 'title' => 'כפול', 'boxes' => []],
                // An id too long to be the spec's, and a number that is no count.
                ['id' => str_repeat('s', 101), 'n' => 0, 'title' => 'אישור', 'boxes' => []],
            ],
        ];
    };
    $expected = [
        ['id' => 's1', 'n' => 1, 'title' => 'פרטי העובד', 'boxes' => [['page' => 1, 'x' => 0.0714, 'y' => 0.2046, 'w' => 0.8571, 'h' => 0.1542]]],
        ['id' => null, 'n' => 2, 'title' => str_repeat('א', 120), 'boxes' => [['page' => 1, 'x' => 0.5, 'y' => 0.9, 'w' => 0.5, 'h' => 0.1]]],
        ['id' => null, 'n' => null, 'title' => '', 'boxes' => []],
        ['id' => null, 'n' => null, 'title' => 'חתימות', 'boxes' => []],
        ['id' => 's5', 'n' => null, 'title' => 'הערות', 'boxes' => [['page' => 1, 'x' => 0.1, 'y' => 0.6, 'w' => 0.8, 'h' => 0.1]]],
        ['id' => null, 'n' => 6, 'title' => 'כפול', 'boxes' => []],
        ['id' => null, 'n' => null, 'title' => 'אישור', 'boxes' => []],
    ];
    StudioFakes::engine(['generate' => $sectioned]);
    $turn = (string) Str::uuid();
    $send = fn (array $fields) => $this->postJson(route('studio.generate', $this->workspace), ['template_id' => $this->template->id] + $fields);

    $made = $send(['messages' => [['role' => 'user', 'content' => 'טופס בקשה']], 'turn_id' => $turn])->assertOk();
    $id = $made->json('generated_form_id');

    // On the turn, on the turn sent again, and on the form reopened: the same, as kept with its pages.
    expect($made->json('sections'))->toBe($expected)
        ->and($made->json('pages.0.page'))->toBe(1)
        ->and($send(['messages' => [['role' => 'user', 'content' => 'טופס בקשה']], 'turn_id' => $turn])->assertOk()->json())->toMatchArray(['replayed' => true, 'sections' => $expected])
        ->and($this->getJson(route('studio.generated.show', [$this->workspace, $id]))->assertOk()->json('sections'))->toBe($expected)
        ->and(StudioGeneratedForm::find($id)->files['sections'])->toBe($expected);

    // A follow-up whose rendering failed: no pages, so no sections either.
    StudioFakes::engine(['generate' => fn () => \Illuminate\Support\Facades\Http::response(['error' => ['code' => 'layout', 'message' => 'x', 'message_he' => 'הפריסה נכשלה', 'status' => 502]], 502)]);
    $this->edits[] = ['question_he' => null, 'ops' => [editOp(['op' => 'add_section', 'title' => 'פרטי בנק', 'after' => 's1',
        'rows' => [[['type' => 'text', 'label' => 'שם הבנק', 'options' => [], 'check_digit' => null, 'width' => null]]]])]];
    $failed = $send(['generated_form_id' => $id, 'messages' => [['role' => 'user', 'content' => 'טופס בקשה'], ['role' => 'assistant', 'content' => 'הכנתי'], ['role' => 'user', 'content' => 'הוסיפו סעיף פרטי בנק']],
        'turn_id' => (string) Str::uuid(), 'base_revision' => 1])->assertOk();
    expect($failed->json())->toMatchArray(['status' => 'failed', 'pages' => [], 'sections' => null]);

    // Rendered again by an engine that says nothing of its sections: none, never the old ones.
    StudioFakes::engine(['generate' => fn () => ['engine_version' => '0.5.3.13', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס')),
        'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)), 'page_count' => 1, 'previews' => [['page' => 1, 'png_b64' => base64_encode(StudioFakes::png())]]]]);
    $rendered = $this->postJson(route('studio.generated.render', [$this->workspace, $id]), ['base_revision' => 2])->assertOk();
    expect($rendered->json('status'))->toBe('ready')
        ->and($rendered->json('pages'))->toHaveCount(1)
        ->and($rendered->json('sections'))->toBeNull();
});

it('says nothing of section frames it could not read, the form being whole, and logs it for us (0.5.3.15)', function () {
    \Illuminate\Support\Facades\Log::spy();
    $detail = "KeyError: 'bbox' " . str_repeat('x', 300);
    StudioFakes::engine(['generate' => fn () => ['engine_version' => '0.5.3.15', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס')),
        'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)), 'page_count' => 1, 'previews' => [['page' => 1, 'png_b64' => base64_encode(StudioFakes::png())]],
        'warnings' => ["sections_unavailable: {$detail}"],
        'sections' => [['id' => 's1', 'n' => 1, 'title' => 'פרטי העובד', 'boxes' => []]],
    ]]);

    $response = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
    ])->assertOk();

    // The engine's words kept; in Hebrew, nothing of it - never «יש בתבנית פרט שלא הצלחנו לקרוא…».
    expect($response->json('status'))->toBe('ready')
        ->and($response->json('warnings.0'))->toStartWith('sections_unavailable: ')
        ->and($response->json('warnings_he'))->toBe([])
        ->and($response->json('sections.0.boxes'))->toBe([]);

    // Logged for us, its detail cut at 200 characters: by the turn, and by itself.
    expect(\App\Service\Studio\StudioTemplateReading::engineWarnings(["sections_unavailable: {$detail}"]))->toBe([]);
    \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')->with('Studio engine warning not said', \Mockery::on(
        fn (array $context) => $context['code'] === 'sections_unavailable' && str_starts_with($context['detail'], "KeyError: 'bbox'") && mb_strlen($context['detail']) <= 200,
    ))->twice();
});

it('refuses a template from another workspace', function () {
    $other = $this->createUserWorkspace($this->createUser());
    $foreign = StudioTemplate::create(['workspace_id' => $other->id, 'name' => 'x', 'settings' => []]);

    $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $foreign->id,
        'messages' => [['role' => 'user', 'content' => 'טופס']],
    ])->assertNotFound();
});

it('evaluates a new form and four follow-ups, keeping nothing', function () {
    $this->edits = [
        ['question_he' => null, 'ops' => [editOp(['op' => 'add_section', 'title' => 'פרטי בנק', 'rows' => [[['type' => 'text', 'label' => 'שם הבנק', 'options' => [], 'check_digit' => null, 'width' => null]]]])]],
        ['question_he' => null, 'ops' => [editOp(['op' => 'add_field', 'section' => 's1', 'new_field' => ['type' => 'phone', 'label' => 'טלפון נייד', 'options' => [], 'check_digit' => null, 'width' => null]])]],
        ['question_he' => null, 'ops' => [editOp(['op' => 'update_field', 'field' => 'f1', 'changes' => ['label' => 'שם משפחה כפי שמופיע בתעודת הזהות', 'type' => null, 'options' => null, 'width' => null, 'check_digit' => null]])]],
        ['question_he' => null, 'ops' => [editOp(['op' => 'remove_section', 'section' => 's1'])]],
    ];

    $exit = Artisan::call('studio:eval-form', ['workspace' => $this->workspace->id, '--user' => $this->user->email, '--json' => true]);
    $report = json_decode(Artisan::output(), true);

    expect($exit)->toBe(0)
        ->and(array_column($report['turns'], 'turn'))->toBe(['make', 'add section', 'add field', 'rename field', 'remove section'])
        // The field asked for is one the section does not have ("מספר זהות" it has), in the section's own name.
        ->and($report['turns'][2]['message'])->toBe('הוסיפו לסעיף „פרטי העובד“ שדה מספר טלפון נייד')
        ->and(array_column($report['turns'], 'pass'))->each->toBeTrue()
        ->and($report['turns'][1]['reply_he'])->toBe('הוספנו סעיף 2 "פרטי בנק" (שדה אחד). שאר הטופס לא השתנה.')
        ->and(StudioGeneratedForm::query()->count())->toBe(0)
        ->and(Storage::allFiles('studio/' . $this->workspace->id . '/generated'))->toBe([]);
});

describe('a follow-up is applied once', function () {
    beforeEach(function () {
        $this->bank = ['question_he' => null, 'ops' => [editOp([
            'op' => 'add_section', 'title' => 'פרטי בנק', 'after' => 's1',
            'rows' => [[['type' => 'text', 'label' => 'שם הבנק', 'options' => [], 'check_digit' => null, 'width' => null]]],
        ])]];
        $this->messages = [
            ['role' => 'user', 'content' => 'טופס בקשה'],
            ['role' => 'assistant', 'content' => 'הכנתי'],
            ['role' => 'user', 'content' => 'הוסיפו סעיף פרטי בנק'],
        ];
        $this->send = fn (array $fields) => $this->postJson(route('studio.generate', $this->workspace), ['template_id' => $this->template->id] + $fields);
        $this->firstTurn = (string) Str::uuid();
        $first = ($this->send)(['messages' => [['role' => 'user', 'content' => 'טופס בקשה']], 'turn_id' => $this->firstTurn])->assertOk();
        $this->id = $first->json('generated_form_id');
        expect($first->json('revision'))->toBe(1);
    });

    it('answers a first message sent again from the form its first sending made', function () {
        $calls = count($this->calls);

        $again = ($this->send)(['messages' => [['role' => 'user', 'content' => 'טופס בקשה']], 'turn_id' => $this->firstTurn])->assertOk();

        expect($again->json())->toMatchArray(['generated_form_id' => $this->id, 'replayed' => true, 'revision' => 1])
            ->and(count($this->calls))->toBe($calls)
            ->and(StudioGeneratedForm::query()->count())->toBe(1);
    });

    it('answers a message sent again after "ביטול" from the turn it was, and a stale one with a 409 and the form as it is', function () {
        $turn = (string) Str::uuid();
        $this->edits[] = $this->bank;

        // The call the person cancelled still completes on the server.
        $done = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => $turn, 'base_revision' => 1])->assertOk();
        $calls = count($this->calls);
        $renders = count($this->generated);

        // Sent again as the same message: its stored outcome, no model call.
        $replayed = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => $turn, 'base_revision' => 1])->assertOk();

        expect($replayed->json())->toMatchArray(['replayed' => true, 'turn_id' => $turn, 'revision' => 2, 'reply_he' => $done->json('reply_he')])
            ->and(array_column($replayed->json('spec.sections'), 'title'))->toBe(['פרטי העובד', 'פרטי בנק']);

        // Sent again as a new message, written against the revision before: nothing applied.
        $stale = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => (string) Str::uuid(), 'base_revision' => 1])
            ->assertStatus(409);

        expect($stale->json())->toMatchArray([
            'conflict' => 'stale', 'message' => trans('studio.generate.conflict_stale'), 'revision' => 2, 'status' => 'ready',
            'reply_he' => $done->json('reply_he'), 'generated_form_id' => $this->id,
        ])
            ->and($stale->json('pages.0.url'))->toContain('/studio-files')
            ->and(array_column($stale->json('spec.sections'), 'title'))->toBe(['פרטי העובד', 'פרטי בנק'])
            ->and(count($this->calls))->toBe($calls)
            ->and(count($this->generated))->toBe($renders)
            ->and(array_column(StudioGeneratedForm::find($this->id)->spec['sections'], 'title'))->toBe(['פרטי העובד', 'פרטי בנק']);
    });

    it('applies nothing when another call completed a turn while the model was answering', function () {
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
            // Meanwhile, the cancelled call completes.
            StudioGeneratedForm::query()->whereKey($this->id)->update(['revision' => 2]);

            return $this->bank;
        });

        $response = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => (string) Str::uuid(), 'base_revision' => 1])
            ->assertStatus(409)
            ->assertJsonPath('conflict', 'stale');

        expect(array_column(StudioGeneratedForm::find($this->id)->spec['sections'], 'title'))->toBe(['פרטי העובד'])
            ->and(array_column($response->json('spec.sections'), 'title'))->toBe(['פרטי העובד']);
    });

    it('does not work a turn twice while it is being worked, and takes one dead for three minutes as gone', function () {
        $turn = (string) Str::uuid();
        $running = fn (int $secondsAgo) => StudioGeneratedForm::query()->whereKey($this->id)->update([
            'turns' => json_encode([$turn => ['status' => 'running', 'at' => now()->subSeconds($secondsAgo)->toIso8601String()]]),
        ]);
        $running(10);
        $calls = count($this->calls);

        ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => $turn, 'base_revision' => 1])
            ->assertStatus(409)->assertJsonPath('conflict', 'in_progress')->assertJsonPath('message', trans('studio.generate.conflict_in_progress'));
        ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => (string) Str::uuid(), 'base_revision' => 1])
            ->assertStatus(409)->assertJsonPath('conflict', 'in_progress');
        expect(count($this->calls))->toBe($calls);

        $running(400);
        $this->edits[] = $this->bank;
        $done = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => $turn, 'base_revision' => 1])
            ->assertOk()->assertJsonPath('revision', 2);
        $calls = count($this->calls);

        // Sent again once it completed, from a client that waited on base 1:
        // the turn's id is read before its revision, so this is its outcome, not "stale".
        ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => $turn, 'base_revision' => 1])
            ->assertOk()
            ->assertJsonPath('replayed', true)
            ->assertJsonPath('revision', 2)
            ->assertJsonPath('reply_he', $done->json('reply_he'));
        expect(count($this->calls))->toBe($calls);
    });

    it('renders the stored spec again for "ניסיון נוסף", with no model call and the revision unchanged', function () {
        StudioFakes::engine(['generate' => fn () => \Illuminate\Support\Facades\Http::response(['error' => ['code' => 'layout', 'message' => 'x', 'message_he' => 'הפריסה נכשלה', 'status' => 502]], 502)]);
        $this->edits[] = $this->bank;
        $failed = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => (string) Str::uuid(), 'base_revision' => 1])->assertOk();
        expect($failed->json())->toMatchArray(['status' => 'failed', 'revision' => 2, 'error' => 'הפריסה נכשלה', 'docx_url' => null]);

        StudioFakes::engine(['generate' => function (Request $request) {
            $this->generated[] = $request->data();

            return ['engine_version' => '0.5.2', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס')), 'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
                'page_count' => 1, 'previews' => [['page' => 1, 'png_b64' => base64_encode(StudioFakes::png())]]];
        }]);
        $calls = count($this->calls);

        $this->postJson(route('studio.generated.render', [$this->workspace, $this->id]), ['base_revision' => 1])
            ->assertStatus(409)->assertJsonPath('conflict', 'stale');
        $rendered = $this->postJson(route('studio.generated.render', [$this->workspace, $this->id]), ['base_revision' => 2])->assertOk();

        expect($rendered->json())->toMatchArray(['status' => 'ready', 'revision' => 2, 'error' => null, 'reply_he' => null])
            ->and($rendered->json('docx_url'))->toContain('/studio-files')
            ->and(end($this->generated)['spec']['sections'][1]['title'])->toBe('פרטי בנק')
            ->and(count($this->calls))->toBe($calls);
    });

    it('takes the next follow-up on a form drafted before revisions existed', function () {
        // As rows from before the migration read: revision 0, no turns.
        StudioGeneratedForm::query()->whereKey($this->id)->update(['revision' => 0, 'turns' => null]);
        $old = $this->getJson(route('studio.generated.show', [$this->workspace, $this->id]))->assertOk();
        expect($old->json('revision'))->toBe(0);

        $this->edits[] = $this->bank;
        $next = ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages, 'turn_id' => (string) Str::uuid(), 'base_revision' => 0])->assertOk();

        expect($next->json('revision'))->toBe(1)
            ->and(array_column($next->json('spec.sections'), 'title'))->toBe(['פרטי העובד', 'פרטי בנק']);

        // A client that sends neither id nor revision is served as before.
        $this->edits[] = ['question_he' => 'מה להוסיף?', 'ops' => []];
        ($this->send)(['generated_form_id' => $this->id, 'messages' => $this->messages])->assertOk()->assertJsonPath('revision', 2);
    });
});

describe('what the template prints', function () {
    beforeEach(function () {
        $this->spec = fn (array $fields) => [
            'reply_he' => 'הכנתי טופס.',
            'spec' => [
                'title' => 'בקשה לעבודה היברידית', 'to' => 'אל: מינהל משאבי אנוש', 'from' => 'מאת : אגף הגבייה', 'intro' => null,
                'sections' => [['n' => 1, 'title' => 'פרטי הבקשה', 'rows' => [$fields]]],
                'declaration' => null, 'signatures' => [['role' => 'המבקש']], 'form_code' => null, 'version_label' => '10.2026',
            ],
        ];
        $this->days = ['type' => 'checkboxes', 'label' => 'ימים מבוקשים לעבודה מרחוק', 'options' => ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'יום שבת'], 'check_digit' => null, 'width' => null];
        $this->ordinals = ['type' => 'choice', 'label' => 'מספר הילד במשפחה', 'options' => ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'], 'check_digit' => null, 'width' => null];
    });

    it('prints the addressee and the sender once, and offers the days the organisation works', function () {
        StudioFakes::llm(fn (ScriptedCompleter $call) => ($this->spec)([$this->days, $this->ordinals]));

        $spec = $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'messages' => [['role' => 'user', 'content' => 'טופס בקשה לעבודה היברידית עם הימים המבוקשים']],
        ])->assertOk()->json('spec');
        $fields = $spec['sections'][0]['rows'][0];

        expect($spec['to'])->toBe('מינהל משאבי אנוש')
            ->and($spec['from'])->toBe('אגף הגבייה')
            ->and($fields[0]['options'])->toBe(['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי'])
            // Ordinals are not days: "the sixth child" stays.
            ->and($fields[1]['options'])->toBe($this->ordinals['options'])
            ->and(end($this->generated)['spec']['to'])->toBe('מינהל משאבי אנוש')
            ->and(end($this->generated)['spec']['sections'][0]['rows'][0][0]['options'])->toHaveCount(5)
            ->and(\App\Console\Commands\Studio\StudioEvalFormCommand::printed($spec))->toBe([]);
    });

    it('keeps Friday or Saturday when the person names them', function () {
        StudioFakes::llm(fn (ScriptedCompleter $call) => ($this->spec)([$this->days]));
        $days = fn (string $request) => $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'messages' => [['role' => 'user', 'content' => $request]],
        ])->assertOk()->json('spec.sections.0.rows.0.0.options');

        expect($days('טופס לעבודה מהבית, כולל יום שישי'))->toBe(['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי'])
            ->and($days('טופס לדיווח על עבודה בשבת'))->toBe(['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שבת'])
            ->and($days('טופס לדיווח על השבתה של המערכת'))->toHaveCount(5);
    });

    it('cleans a follow-up\'s lines and new days, and leaves the days nobody asked about', function () {
        $first = $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
        ])->assertOk();
        $id = $first->json('generated_form_id');
        // A form drafted before: its days list holds Saturday.
        $form = StudioGeneratedForm::find($id);
        $spec = $form->spec;
        $spec['sections'][0]['rows'][] = [['id' => 'f90', 'type' => 'checkboxes', 'label' => 'ימי עבודה', 'options' => ['יום ראשון', 'יום שני', 'יום שלישי', 'יום שבת'], 'check_digit' => null, 'width' => null]];
        $form->forceFill(['spec' => $spec])->save();

        $this->edits[] = ['question_he' => null, 'ops' => [
            editOp(['op' => 'set', 'key' => 'to', 'value' => 'אל: אגף הגבייה']),
            editOp(['op' => 'add_section', 'title' => 'זמינות', 'rows' => [[['type' => 'checkboxes', 'label' => 'ימי זמינות', 'options' => ['יום א\'', 'יום ב\'', 'יום ג\'', 'יום ו\'', 'יום ש\''], 'check_digit' => null, 'width' => null]]]]),
        ]];
        $after = $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'generated_form_id' => $id,
            'messages' => [['role' => 'user', 'content' => 'טופס בקשה'], ['role' => 'assistant', 'content' => 'הכנתי'], ['role' => 'user', 'content' => 'שנו את הנמען לאגף הגבייה והוסיפו סעיף זמינות']],
            'base_revision' => 1,
        ])->assertOk()->json('spec');

        expect($after['to'])->toBe('אגף הגבייה')
            ->and(collect($after['sections'][0]['rows'])->flatten(1)->firstWhere('id', 'f90')['options'])->toBe(['יום ראשון', 'יום שני', 'יום שלישי', 'יום שבת'])
            ->and($after['sections'][1]['rows'][0][0]['options'])->toBe(["יום א'", "יום ב'", "יום ג'"]);
    });

    it('fails the eval of a form whose lines repeat the template\'s label or whose days the organisation does not work', function () {
        expect(\App\Console\Commands\Studio\StudioEvalFormCommand::printed([
            'to' => 'אל: מינהל משאבי אנוש', 'from' => 'אלעד כהן',
            'sections' => [['rows' => [[['label' => 'ימים', 'options' => ['יום ראשון', 'יום שני', 'יום שבת']], ['label' => 'מספר הילד', 'options' => ['ראשון', 'שני', 'שישי']]]]]],
        ]))->toBe([
            'to repeats the label the template prints: "אל: מינהל משאבי אנוש"',
            '"ימים" offers "יום שבת", a day the organisation does not work',
        ]);
    });
});

it('judges a follow-up by what changed, not by the order Postgres keeps a spec\'s keys in', function () {
    $command = app(\App\Console\Commands\Studio\StudioEvalFormCommand::class);
    $untouched = (new ReflectionMethod($command, 'untouched'));
    $section = ['id' => 's1', 'n' => 1, 'title' => 'פרטי העובד', 'rows' => [[['id' => 'f1', 'type' => 'text', 'label' => 'שם', 'options' => [], 'check_digit' => null, 'width' => null]]]];
    $stored = ['rows' => [[['width' => null, 'id' => 'f1', 'type' => 'text', 'label' => 'שם', 'options' => [], 'check_digit' => null]]], 'title' => 'פרטי העובד', 'n' => 1, 'id' => 's1'];
    $spec = fn (array $section) => ['title' => 'טופס', 'to' => null, 'from' => null, 'intro' => null, 'sections' => [$section], 'declaration' => 'default', 'signatures' => [], 'form_code' => null, 'version_label' => '10.2026'];

    expect($untouched->invoke($command, $spec($stored), $spec($section), []))->toBe([])
        ->and($untouched->invoke($command, $spec($stored), $spec(['title' => 'אחר'] + $section), []))->toBe(['"פרטי העובד" changed though nobody asked']);
});

describe('a stalled model call', function () {
    it('asks for a new form once more on a fresh connection, 60 s then 30 s, and makes it', function () {
        \Illuminate\Support\Facades\Log::spy();
        $stalls = 1;
        $spec = null;
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$stalls) {
            if ($stalls-- > 0) {
                throw new RuntimeException('cURL error 28: Operation timed out after 60001 milliseconds');
            }

            return ['reply_he' => 'הכנתי טופס.', 'spec' => [
                'title' => 'בקשה', 'to' => null, 'from' => null, 'intro' => null,
                'sections' => [['n' => 1, 'title' => 'פרטים', 'rows' => [[['type' => 'text', 'label' => 'שם', 'options' => [], 'check_digit' => null, 'width' => null]]]]],
                'declaration' => null, 'signatures' => [], 'form_code' => null, 'version_label' => '10.2026',
            ]];
        });

        $response = $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
        ])->assertOk();
        $caps = array_map(fn ($completer) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($completer), $this->calls->getArrayCopy());

        expect($response->json('status'))->toBe('ready')
            ->and($response->json('spec.title'))->toBe('בקשה')
            ->and($caps)->toBe([60, 30])
            ->and($this->calls[0])->not->toBe($this->calls[1])
            ->and(StudioGeneratedForm::query()->count())->toBe(1);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')->with('Studio model call stalled', \Mockery::on(fn (array $context) => $context['call'] === 'generate_make' && $context['attempt'] === 1 && $context['retry'] === true))->once();
    });

    it('says it could not, changes nothing, and frees the message at once, when a follow-up stalls twice (20 s, then 15 s)', function () {
        $first = $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
        ])->assertOk();
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw new RuntimeException('cURL error 28: Operation timed out after 20001 milliseconds'));
        $turn = (string) Str::uuid();
        $send = fn () => $this->postJson(route('studio.generate', $this->workspace), [
            'template_id' => $this->template->id,
            'generated_form_id' => $first->json('generated_form_id'),
            'messages' => [['role' => 'user', 'content' => 'טופס בקשה'], ['role' => 'assistant', 'content' => 'הכנתי'], ['role' => 'user', 'content' => 'הוסיפו סעיף פרטי בנק']],
            'turn_id' => $turn,
            'base_revision' => 1,
        ]);

        $response = $send()->assertOk();
        $caps = array_map(fn ($completer) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($completer), $this->calls->getArrayCopy());

        expect($response->json())->toMatchArray(['status' => 'ready', 'revision' => 1, 'error' => trans('studio.generate.failed', [], 'he')])
            ->and($response->json('spec'))->toBe($first->json('spec'))
            ->and($caps)->toBe([20, 15])
            // Given up, the turn is over: the same message sent again is worked again, not "in progress".
            ->and(StudioGeneratedForm::find($first->json('generated_form_id'))->turns[$turn] ?? null)->toBeNull();

        $this->edits[] = ['question_he' => null, 'ops' => [editOp(['op' => 'add_section', 'title' => 'פרטי בנק', 'rows' => [[['type' => 'text', 'label' => 'שם הבנק', 'options' => [], 'check_digit' => null, 'width' => null]]]])]];
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => array_shift($this->edits));
        $send()->assertOk()->assertJsonPath('revision', 2);
    });
});

it('keeps a turn within its budget: a retry gets what is left after room to render, and the rendering what is left', function () {
    config(['studio.generate.budget_seconds' => 35]);
    $stalls = 1;
    $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$stalls) {
        if ($stalls-- > 0) {
            throw new RuntimeException('cURL error 28: Operation timed out after 25001 milliseconds');
        }

        return ['reply_he' => 'הכנתי טופס.', 'spec' => [
            'title' => 'בקשה', 'to' => null, 'from' => null, 'intro' => null,
            'sections' => [['n' => 1, 'title' => 'פרטים', 'rows' => [[['type' => 'text', 'label' => 'שם', 'options' => [], 'check_digit' => null, 'width' => null]]]]],
            'declaration' => null, 'signatures' => [], 'form_code' => null, 'version_label' => '10.2026',
        ]];
    });
    $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה']],
    ])->assertOk()->assertJsonPath('status', 'ready');
    $caps = array_map(fn ($completer) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($completer), $this->calls->getArrayCopy());

    // 35 s in all, 10 kept to render: about 25 for each try, not 60 and 30.
    expect($caps[0])->toBeGreaterThanOrEqual(23)->toBeLessThanOrEqual(25)
        ->and($caps[1])->toBeLessThanOrEqual(25)
        ->and(config('studio.generate.timeouts.make'))->toBe([60, 30]);
});

it('prints the organisation\'s prefix and a line to fill in when the form has no number yet, and nothing for an organisation with none', function () {
    $own = fn (?string $code, string $prefix) => \App\Service\Studio\StudioTemplateRenderer::withOwnCode(['form_code' => $code], ['form_code_prefix' => $prefix])['form_code'];

    expect($own(null, 'בל/'))->toBe('בל/ ______')
        ->and($own('', 'בל/'))->toBe('בל/ ______')
        ->and($own('בל/9001', 'בל/'))->toBe('בל/9001')
        ->and($own(null, ''))->toBeNull()
        ->and($own('9001', ''))->toBe('טופס 9001');

    // The demo template, a turn whose form has no number: the footer still says whose form it is.
    $this->calls = \Tests\Helpers\StudioFakes::llm(fn () => [
        'reply_he' => 'הכנו טופס.',
        'spec' => ['title' => 'בקשה', 'to' => null, 'from' => null, 'intro' => null, 'sections' => [['n' => 1, 'title' => 'פרטים', 'rows' => [[['type' => 'text', 'label' => 'שם', 'options' => [], 'check_digit' => null, 'width' => null]]]]],
            'declaration' => null, 'signatures' => [], 'form_code' => null, 'version_label' => '10.2026'],
    ]);
    $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה קצר']],
    ])->assertOk()->assertJsonPath('spec.form_code', null);

    expect(end($this->generated)['spec']['form_code'])->toBe('בל/ ______');
});

it('closes each approval section with its own signer for an engine that draws it, and draws every signer at the end for one that does not', function () {
    $approval = [
        'reply_he' => 'הכנו טופס.',
        'spec' => ['title' => 'בקשה לעבודה נוספת', 'to' => null, 'from' => null, 'intro' => null, 'sections' => [
            ['n' => 1, 'title' => 'פרטי העובד', 'signer' => null, 'rows' => [[['type' => 'text', 'label' => 'שם מלא', 'options' => [], 'check_digit' => null, 'width' => null]]]],
            ['n' => 2, 'title' => 'אישור ממונה ישיר', 'signer' => 'ממונה ישיר', 'rows' => [[['type' => 'textarea', 'label' => 'הערות', 'options' => [], 'check_digit' => null, 'width' => null]]]],
        ], 'declaration' => null, 'signatures' => [['role' => 'המבקש'], ['role' => 'ממונה ישיר']], 'form_code' => '9001', 'version_label' => '10.2026'],
    ];
    $this->calls = \Tests\Helpers\StudioFakes::llm(fn () => $approval);
    $send = fn () => $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'messages' => [['role' => 'user', 'content' => 'טופס בקשה לעבודה נוספת עם אישור ממונה']],
    ])->assertOk();

    // The engine here (0.1.0) does not: today's shape, every signer at the end.
    $stored = $send()->json('spec');
    expect($stored['sections'][1]['signer'])->toBe('ממונה ישיר')
        ->and($stored['signatures'])->toBe([['role' => 'המבקש']])
        ->and(end($this->generated)['spec']['signatures'])->toBe([['role' => 'המבקש'], ['role' => 'ממונה ישיר']])
        ->and(array_filter(array_column(end($this->generated)['spec']['sections'], 'signer')))->toBe([]);

    // From the engine version that draws it, the section carries its signer.
    config(['studio.generate.section_signers_from' => '0.1.0']);
    \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');
    $send();
    expect(end($this->generated)['spec']['sections'][1]['signer'])->toBe('ממונה ישיר')
        ->and(end($this->generated)['spec']['signatures'])->toBe([['role' => 'המבקש']]);
});

it('adds "פרטי בנק" to the hybrid-work form before its approvals, and the engine numbers the sections in the order it prints them', function () {
    // The hybrid-work form as a new form is made now: each approval with its own signer.
    $hybrid = json_decode(file_get_contents(base_path('tests/fixtures/studio-form-hybrid-t1.json')), true);
    $hybrid['sections'][2]['signer'] = 'ממונה ישיר';
    $hybrid['sections'][3]['signer'] = 'מנהל אגף';
    $bank = collect(json_decode(file_get_contents(base_path('tests/fixtures/studio-form-hybrid-t2.json')), true)['sections'])->firstWhere('title', 'פרטי בנק');
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => isset($call->schema['properties']['ops'])
        // The model appends the new section after the last approval.
        ? ['question_he' => null, 'ops' => [editOp(['op' => 'add_section', 'title' => 'פרטי בנק', 'rows' => $bank['rows'], 'after' => 's4', 'signer' => null])]]
        : ['reply_he' => 'הכנו טופס בקשה לעבודה היברידית.', 'spec' => $hybrid]);
    config(['studio.generate.section_signers_from' => '0.1.0']);
    \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');

    $messages = [['role' => 'user', 'content' => 'טופס בקשה לעבודה היברידית עם אישור ממונה ומנהל אגף']];
    $first = $this->postJson(route('studio.generate', $this->workspace), ['template_id' => $this->template->id, 'messages' => $messages])->assertOk();
    $second = $this->postJson(route('studio.generate', $this->workspace), [
        'template_id' => $this->template->id,
        'generated_form_id' => $first->json('generated_form_id'),
        'messages' => [...$messages, ['role' => 'assistant', 'content' => $first->json('reply_he')], ['role' => 'user', 'content' => 'הוסיפו סעיף פרטי בנק']],
    ])->assertOk();

    $drawn = end($this->generated)['spec'];
    expect($second->json('reply_he'))->toBe('הוספנו סעיף 3 "פרטי בנק" (5 שדות). שאר הטופס לא השתנה.')
        ->and(array_column($second->json('spec.sections'), 'title'))->toBe(['פרטי העובד', 'ימים מבוקשים לעבודה מרחוק', 'פרטי בנק', 'אישור ממונה ישיר', 'אישור מנהל אגף'])
        ->and(array_column($second->json('spec.sections'), 'n'))->toBe([1, 2, 3, 4, 5])
        // The engine gets the approvals last, each with its signer, numbered as they print.
        ->and(array_column($drawn['sections'], 'title'))->toBe(['פרטי העובד', 'ימים מבוקשים לעבודה מרחוק', 'פרטי בנק', 'אישור ממונה ישיר', 'אישור מנהל אגף'])
        ->and(array_column($drawn['sections'], 'n'))->toBe([1, 2, 3, 4, 5])
        ->and(array_column($drawn['sections'], 'signer', 'title'))->toBe(['אישור ממונה ישיר' => 'ממונה ישיר', 'אישור מנהל אגף' => 'מנהל אגף'])
        ->and($drawn['signatures'])->toBe([['role' => 'המבקש']]);
});
