<?php

use App\Models\Forms\Form;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Integration\FormIntegration;
use App\Service\AI\FormChat\FormChatTurnExecutor;
use App\Service\AI\FormChat\FormChatOutputValidator;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;

/**
 * The generator hands the editor a form that has never been saved. If the save
 * then 422s the user loses everything the model wrote, so the one thing that
 * really matters is that generated output survives the actual create endpoint -
 * not a validator in isolation, but the controller, the form request, the plan
 * rules and FormCleaner, as the owner of a real workspace.
 */
function generated(array $output, array $params = [], array $logicRules = []): array
{
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'טופס';
    $prompt->params = $params + ['presentation_style' => 'classic'];

    $formData = $prompt->processOutput($output);

    // Logic is a second model call in the real job, applied through the same
    // sanitizer instance so conditions can still resolve refs to block ids.
    if ($logicRules !== [] && $prompt->sanitizer() !== null) {
        $formData = $prompt->sanitizer()->applyLogic($formData, $logicRules);
    }

    return $formData;
}

/**
 * The editor does not POST the blueprint on its own - it merges it into the
 * form it already has open, so the payload that reaches the API is a complete
 * form carrying the generated parts. Mirror that here, or the test proves
 * something the product never does.
 */
function saveGenerated(array $generated, $user, $workspace, array $extra = [])
{
    $skeleton = (new \App\Http\Resources\FormResource(
        test()->makeForm($user, $workspace)
    ))->toArray(request());

    return test()->postJson(route('open.forms.store'), array_merge(
        $skeleton,
        $generated,
        ['workspace_id' => $workspace->id],
        $extra,
    ));
}

it('drops generated set-value logic that cannot include its required value payload', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'טופס בדיקה',
        'properties' => [
            ['type' => 'text', 'core' => ['ref' => 'gate', 'name' => 'האם להמשיך']],
            ['type' => 'text', 'core' => ['ref' => 'target', 'name' => 'ערך למילוי']],
        ],
    ], [], [[
        'ref' => 'target',
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'gate', 'type' => 'text'],
                    'operator' => 'equals',
                    'value' => 'כן',
                ],
            ]],
        ],
        'actions' => ['set-value'],
    ]]);

    $target = collect($generated['properties'])->firstWhere('name', 'ערך למילוי');

    expect($target)->not->toHaveKey('logic')
        ->and(FormChatOutputValidator::validate([], $generated['properties'])['valid'])->toBeTrue();

    saveGenerated($generated, $user, $workspace)->assertSuccessful();
});

it('saves generated signing OTP only when the author explicitly requests it', function (string $request, bool $expected) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = $request;
    $prompt->params = [];
    $blueprint = $prompt->processOutput([
        'title' => 'טופס חתימה',
        'properties' => [['type' => 'signature', 'name' => 'חתימה']],
        'require_signer_identity_verification' => true,
    ]);
    $saved = saveGenerated($blueprint, $user, $workspace)->assertSuccessful();
    $form = Form::findOrFail($saved->json('form.id'));
    expect($form->require_signer_identity_verification)->toBe($expected);
})->with([
    ['Create a business contract with signatures', false],
    ['Enable OTP for signatures', true],
    ['חתימה בלי קוד למייל', false],
    ['Add a text field named email verification', false],
    ['Add a heading saying Use OTP', false],
    ['תוסיף אימות אימייל לפני חתימה', true],
]);

it('keeps AI rich-text tables through creation chat editing and save readback', function () {
    $fixture = json_decode(file_get_contents(base_path('../client/test/fixtures/ai-rich-text.json')), true, 512, JSON_THROW_ON_ERROR);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $generated = generated([
        'title' => 'הצעת מחיר',
        'submitted_text' => '**תודה על הפנייה**',
        'properties' => [
            ['type' => 'nf-text', 'name' => 'פירוט', 'content' => $fixture['markdown']],
            ['type' => 'text', 'name' => 'שם', 'help' => '**יש למלא שם מלא**', 'prefill' => '**טקסט רגיל**'],
            ['type' => 'rich_text', 'name' => 'הערות', 'prefill' => $fixture['markdown']],
        ],
    ]);
    $saved = saveGenerated($generated, $user, $workspace)->assertSuccessful();
    $form = Form::findOrFail($saved->json('form.id'));

    expect($form->properties[0]['content'])->toBe($fixture['html'])
        ->and($form->properties[1]['help'])->toContain('<strong>יש למלא שם מלא</strong>')
        ->and($form->properties[1]['prefill'])->toBe('**טקסט רגיל**')
        ->and($form->properties[2]['prefill'])->toBe($fixture['html'])
        ->and($form->submitted_text)->toContain('<strong>תודה על הפנייה</strong>');

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => $form->title, 'properties' => $form->properties],
        [
            'intent' => 'edit', 'summary' => 'עודכן ההסבר',
            'operations' => [[
                'action' => 'update', 'ref' => 'b2', 'changed_keys' => ['help'],
                'block' => ['type' => 'text', 'help' => $fixture['markdown']],
            ]],
            'settings_operations' => [[
                'action' => 'set_success_page', 'submitted_text' => $fixture['markdown'],
            ]],
        ],
        [],
        static fn () => [],
    );
    expect($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['properties'][1]['help'])->toBe($fixture['html'])
        ->and($result['settings']['submitted_text'])->toBe($fixture['html']);

    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), $result['settings'], [
        'properties' => $result['properties'],
    ]))->assertSuccessful();

    $readback = $this->getJson(route('open.forms.show', $form->slug))->assertSuccessful();
    expect($readback->json('properties.0.content'))->toBe($fixture['html'])
        ->and($readback->json('properties.1.help'))->toBe($fixture['html'])
        ->and($readback->json('properties.2.prefill'))->toBe($fixture['html'])
        ->and($readback->json('submitted_text'))->toBe($fixture['html'])
        ->and($readback->json('properties.1.id'))->toBe($form->properties[1]['id']);
});

it('saves a generated form that uses the whole configuration surface', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'טופס הרשמה לכנס',
        'description' => 'נשמח לראותכם',
        'properties' => [
            ['type' => 'nf-text', 'core' => ['ref' => 'intro', 'name' => 'פרטים אישיים']],
            ['type' => 'text', 'core' => ['ref' => 'name', 'name' => 'שם מלא', 'required' => true]],
            ['type' => 'email', 'core' => ['ref' => 'email', 'name' => 'אימייל', 'required' => true]],
            ['type' => 'phone_number', 'core' => ['ref' => 'phone', 'name' => 'טלפון']],
            ['type' => 'number', 'core' => ['ref' => 'guests', 'name' => 'מספר אורחים']],
            ['type' => 'select', 'core' => ['ref' => 'meal', 'name' => 'העדפה תזונתית'], 'select' => [
                'options' => [
                    ['name' => 'רגיל', 'id' => 'רגיל'],
                    ['name' => 'צמחוני', 'id' => 'צמחוני'],
                    ['name' => '0', 'id' => '0'],
                ],
            ]],
            ['type' => 'multi_select', 'core' => ['ref' => 'topics', 'name' => 'נושאים'], 'multi_select' => [
                'options' => [
                    ['name' => 'עיצוב', 'id' => 'עיצוב'],
                    ['name' => 'פיתוח', 'id' => 'פיתוח'],
                ],
            ]],
            ['type' => 'date', 'core' => ['ref' => 'arrival', 'name' => 'תאריך הגעה']],
            ['type' => 'checkbox', 'core' => ['ref' => 'terms', 'name' => 'אישור תנאים', 'required' => true]],
            ['type' => 'rating', 'core' => ['ref' => 'stars', 'name' => 'דירוג']],
            ['type' => 'scale', 'core' => ['ref' => 'scale', 'name' => 'סולם']],
            ['type' => 'slider', 'core' => ['ref' => 'slider', 'name' => 'מחוון']],
            ['type' => 'files', 'core' => ['ref' => 'cv', 'name' => 'קובץ']],
            ['type' => 'url', 'core' => ['ref' => 'site', 'name' => 'אתר']],
            ['type' => 'textarea', 'core' => ['ref' => 'notes', 'name' => 'הערות']],
        ],
        'settings' => [
            'submit_button_text' => 'שליחה',
            're_fillable' => true,
            'use_captcha' => false,
        ],
    ]);

    $response = saveGenerated($generated, $user, $workspace)->assertSuccessful();

    $form = Form::findOrFail($response->json('form.id'));
    expect($form->title)->toBe('טופס הרשמה לכנס')
        ->and(count($form->properties))->toBeGreaterThan(10);
});

it('links the generation prompt when the generated form is first saved', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'צרו טופס הרשמה קצר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ]);

    $response = saveGenerated(
        generated([
            'title' => 'הרשמה',
            'properties' => [
                ['type' => 'text', 'core' => ['ref' => 'name', 'name' => 'שם מלא']],
            ],
        ]),
        $user,
        $workspace,
        ['ai_form_completion_ids' => [$completion->id]],
    )->assertSuccessful();

    expect($completion->fresh()->form_id)->toBe($response->json('form.id'));
});

it('does not let a form claim another user generation prompt', function () {
    $otherUser = $this->createUser();
    $completion = AiFormCompletion::create([
        'user_id' => $otherUser->id,
        'form_prompt' => 'מידע מחשבון אחר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    saveGenerated(
        generated([
            'title' => 'טופס',
            'properties' => [
                ['type' => 'text', 'core' => ['ref' => 'name', 'name' => 'שם']],
            ],
        ]),
        $user,
        $workspace,
        ['ai_form_completion_ids' => [$completion->id]],
    )
        ->assertStatus(422)
        ->assertJsonValidationErrors('ai_form_completion_ids.0');

    expect($completion->fresh()->form_id)->toBeNull();
});

it('links a deferred prompt on update if it finishes after the first save', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'הוסיפו שדה שהסתיים בזמן השמירה',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FIELDS,
        'ip' => '127.0.0.1',
    ]);
    $payload = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $payload['ai_form_completion_ids'] = [$completion->id];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])->assertSuccessful();

    expect($completion->fresh()->form_id)->toBe($form->id);
});

it('accepts a resent save carrying prompts this form already linked, and no other form\'s', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    // The factory's `password => false` reads back as "0" and makes every
    // save of it a change; the editor sends the null an open form has.
    $form = $this->createForm($user, $workspace, ['password' => null]);
    $other = $this->createForm($user, $workspace);
    $prompt = fn (?Form $linked) => tap(AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'הוסיפו שדה',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FIELDS,
        'ip' => '127.0.0.1',
    ]), fn ($completion) => $linked && $completion->forceFill(['form_id' => $linked->id])->save());
    $mine = $prompt(null);
    $payload = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $payload['title'] = 'Saved with AI';
    $payload['ai_form_completion_ids'] = [$mine->id];
    $sent = ['If-Match' => $payload['etag']];

    $this->putJson(route('open.forms.update', $form), $payload, $sent)
        ->assertSuccessful()->assertJsonPath('status', 'updated');
    $this->putJson(route('open.forms.update', $form), $payload, $sent)
        ->assertSuccessful()->assertJsonPath('status', 'no_op');
    expect($mine->fresh()->form_id)->toBe($form->id);

    $theirs = $prompt($other);
    $current = (new \App\Http\Resources\FormResource($form->fresh()))->toArray(request());
    $this->putJson(route('open.forms.update', $form), [
        ...$current, 'ai_form_completion_ids' => [$theirs->id],
    ], ['If-Match' => $current['etag']])
        ->assertStatus(422)->assertJsonValidationErrors('ai_form_completion_ids.0');
    expect($theirs->fresh()->form_id)->toBe($other->id);
});

it('saves a generated form carrying conditional logic and a computed total', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'שאלון',
        'properties' => [
            ['type' => 'select', 'core' => ['ref' => 'has_car', 'name' => 'יש רכב?'], 'select' => [
                'options' => [['name' => 'כן', 'id' => 'כן'], ['name' => 'לא', 'id' => 'לא']],
            ]],
            ['type' => 'text', 'core' => ['ref' => 'plate', 'name' => 'מספר רישוי']],
            ['type' => 'number', 'core' => ['ref' => 'q1', 'name' => 'ניקוד 1']],
            ['type' => 'number', 'core' => ['ref' => 'q2', 'name' => 'ניקוד 2']],
            ['type' => 'computed', 'core' => ['ref' => 'total', 'name' => 'סה"כ'],
                'formula' => '{q1} + {q2}', 'display_style' => 'text'],
        ],
    ], [], [
        [
            'ref' => 'plate',
            'actions' => ['show-block', 'require-answer'],
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [
                    ['value' => [
                        'property_meta' => ['id' => 'has_car', 'type' => 'select'],
                        'operator' => 'equals',
                        'value' => 'כן',
                    ]],
                ],
            ],
        ],
    ]);

    $response = saveGenerated($generated, $user, $workspace)->assertSuccessful();

    $properties = collect(Form::findOrFail($response->json('form.id'))->properties);
    $plate = $properties->firstWhere('name', 'מספר רישוי');
    $hasCar = $properties->firstWhere('name', 'יש רכב?');
    $condition = $plate['logic']['conditions']['children'][0];

    // The condition has to name the block's real id. A leaked ref would look
    // fine in the payload and silently never match at runtime.
    expect($plate['logic']['actions'])->toContain('show-block')
        ->and($condition['value']['property_meta']['id'])->toBe($hasCar['id'])
        ->and($condition['identifier'])->not->toBeEmpty();

    config(['formy.computed_fields' => true]);
    $resolved = app(\App\Service\Forms\Computed\ComputedFieldResolver::class)->resolveForForm(
        Form::findOrFail($response->json('form.id')),
        [
            $properties->firstWhere('name', 'ניקוד 1')['id'] => 3,
            $properties->firstWhere('name', 'ניקוד 2')['id'] => 4,
        ],
    );
    expect($resolved[$properties->firstWhere('type', 'computed')['id']])->toBe(7.0);
});

it('saves a focused form the model filled with hostile values', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'טופס',
        'properties' => [
            // Blank name, prose where an integer belongs, an option named zero,
            // and a formula referring to a field that does not exist.
            ['type' => 'text', 'core' => ['ref' => 'blank', 'name' => ''], 'max_char_limit' => 'ללא הגבלה'],
            ['type' => 'select', 'core' => ['ref' => 'kids', 'name' => 'כמה ילדים?'], 'select' => [
                'options' => [['name' => '0', 'id' => '0'], ['name' => '1', 'id' => '1']],
            ]],
            ['type' => 'computed', 'core' => ['ref' => 'bad', 'name' => 'חישוב'],
                'formula' => 'SUM({nope})', 'display_style' => 'text'],
        ],
    ], ['presentation_style' => 'focused'], [
        // Two separately-broken rules. Keeping both faults in one rule would
        // let either guard alone hold the assertion up, so neither would
        // really be tested.
        [
            // Sound condition, invented action.
            'ref' => 'kids',
            'actions' => ['not-a-real-action'],
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [
                    ['value' => [
                        'property_meta' => ['id' => 'blank', 'type' => 'text'],
                        'operator' => 'equals',
                        'value' => 'x',
                    ]],
                ],
            ],
        ],
        [
            // Real action, condition on a block that was never generated.
            'ref' => 'blank',
            'actions' => ['show-block'],
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [
                    ['value' => [
                        'property_meta' => ['id' => 'nope', 'type' => 'text'],
                        'operator' => 'equals',
                        'value' => 'x',
                    ]],
                ],
            ],
        ],
    ]);

    $response = saveGenerated($generated, $user, $workspace)->assertSuccessful();

    $form = Form::findOrFail($response->json('form.id'));
    $names = collect($form->properties)->pluck('name');

    $kids = collect($form->properties)->firstWhere('name', 'כמה ילדים?');
    $renamed = collect($form->properties)->firstWhere('type', 'text');

    expect($names)->not->toContain('')
        ->and($names)->toContain('כמה ילדים?')
        ->and($kids['logic'] ?? null)->toBeNull()
        ->and($renamed['logic'] ?? null)->toBeNull();
});

it('creates the notification the generator wrote once the form exists', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'טופס יצירת קשר',
        'properties' => [
            ['type' => 'email', 'core' => ['ref' => 'email', 'name' => 'אימייל']],
            ['type' => 'textarea', 'core' => ['ref' => 'msg', 'name' => 'הודעה']],
        ],
        'notifications' => [
            'owner_notification' => [
                'subject' => 'פנייה חדשה מהאתר',
                'email_content' => 'התקבלה פנייה חדשה.',
            ],
        ],
    ]);

    $formId = saveGenerated($generated, $user, $workspace)->assertSuccessful()->json('form.id');

    $this->postJson("/forms/{$formId}/ai/notifications", [
        'notifications' => $generated['notifications'] ?? [],
    ])->assertSuccessful();

    $integrations = FormIntegration::where('form_id', $formId)->get();

    expect($integrations)->toHaveCount(1)
        ->and($integrations->first()->integration_id)->toBe('email')
        ->and($integrations->first()->data->send_to)->toBe($user->email);
});

it('does not create the same notification twice if the request is repeated', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'טופס',
        'properties' => [['type' => 'email', 'core' => ['ref' => 'email', 'name' => 'אימייל']]],
        'notifications' => [
            'owner_notification' => ['subject' => 'נושא', 'email_content' => 'תוכן'],
        ],
    ]);

    $formId = saveGenerated($generated, $user, $workspace)->assertSuccessful()->json('form.id');
    $payload = ['notifications' => $generated['notifications'] ?? []];

    $this->postJson("/forms/{$formId}/ai/notifications", $payload)->assertSuccessful();
    $this->postJson("/forms/{$formId}/ai/notifications", $payload)->assertSuccessful();

    expect(FormIntegration::where('form_id', $formId)->count())->toBe(1);
});

it('refuses to attach a generated notification to someone else\'s form', function () {
    $owner = $this->createUser();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace);

    $this->actingAsUser();

    $this->postJson("/forms/{$form->id}/ai/notifications", [
        'notifications' => [
            'owner_notification' => ['subject' => 'נושא', 'email_content' => 'תוכן'],
        ],
    ])->assertForbidden();

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('saves a generated form the language guard had to repair', function () {
    // The guard used to throw the whole generation away when the model wrote a
    // button label in English (Sentry FORMY-PHP-2GD). It now drops that copy so
    // the product's Hebrew default takes over — which is only true if the form
    // still saves with the key missing entirely.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $generated = generated([
        'title' => 'טופס משוב',
        'properties' => [
            ['type' => 'text', 'core' => ['ref' => 'name', 'name' => 'שם מלא', 'placeholder' => 'Your name']],
            ['type' => 'text', 'core' => ['ref' => 'notes', 'name' => 'הערות', 'help' => 'Optional']],
        ],
        'settings' => [
            'submit_button_text' => 'Send feedback',
            'submitted_text' => 'Thanks!',
        ],
    ]);

    expect($generated)->not->toHaveKey('submit_button_text')
        ->and($generated)->not->toHaveKey('submitted_text');

    $response = saveGenerated($generated, $user, $workspace)->assertSuccessful();

    $form = Form::findOrFail($response->json('form.id'));
    expect($form->title)->toBe('טופס משוב')
        ->and($form->properties[0])->not->toHaveKey('placeholder')
        ->and($form->properties[1])->not->toHaveKey('help');
});
