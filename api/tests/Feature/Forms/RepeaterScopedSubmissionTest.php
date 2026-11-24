<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use Illuminate\Support\Facades\Queue;

function scopedSubmissionFixture(): array
{
    $fixture = json_decode(file_get_contents(dirname(__DIR__, 4) . '/client/test/fixtures/repeater-scoped-parity.json'), true);
    $fixture['properties'][] = ['id' => 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'name' => 'Respondent', 'type' => 'text'];
    $fixture['answers']['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'] = 'Test respondent';
    return $fixture;
}

function scopedHiddenSourceProperties(array $source): array
{
    $operator = match ($source['type']) {
        'date' => 'before',
        'checkbox' => 'is_checked',
        default => 'is_not_empty',
    };
    $group = [
        'id' => 'lines', 'name' => 'Lines', 'type' => 'repeater', 'required' => true,
        'repeater' => ['version' => 2, 'fields' => [
            ['id' => 'anchor', 'name' => 'Anchor', 'type' => 'text'],
            ['id' => 'detail', 'name' => 'Detail', 'type' => 'text', 'required' => true, 'show_when' => [
                'version' => 1, 'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                    'identifier' => $source['id'], 'value' => [
                        'operator' => $operator,
                        ...($source['type'] === 'date' ? ['value' => '2026-09-15'] : []),
                        'property_meta' => ['id' => $source['id'], 'type' => $source['type'], 'scope' => 'form'],
                    ],
                ]]],
            ]],
        ]],
    ];
    $properties = [$source, [
        'id' => 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'type' => 'text', 'name' => 'Respondent',
    ], $group];
    expect(\App\Service\Forms\RepeaterConditions::validateDefinition($group, $properties))->toBe([]);
    return $properties;
}

beforeEach(function () {
    config(['formy.computed_fields' => true, 'formy.repeatable_groups.enabled' => true]);
    Queue::fake();
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $this->scopedFixture = scopedSubmissionFixture();
    $this->scopedForm = $this->createForm($user, $workspace, [
        'properties' => $this->scopedFixture['properties'],
        'enable_partial_submissions' => true,
        'editable_submissions' => true,
    ]);
});

it('uses the saved phone number when enforcing an item condition before validation', function (bool $hidden) {
    $properties = scopedHiddenSourceProperties([
        'id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number',
        'hidden' => $hidden, 'prefill' => 'IL+972501234567',
    ]);
    $condition = &$properties[2]['repeater']['fields'][1]['show_when']['conditions']['children'][0]['value'];
    $condition['operator'] = 'starts_with';
    $condition['value'] = '+972';
    expect(\App\Service\Forms\RepeaterConditions::validateDefinition($properties[2], $properties))->toBe([]);
    $this->scopedForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'phone' => $hidden ? null : 'IL+972501234567', 'lines' => [['anchor' => 'present']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('lines.0.detail');
    expect($this->scopedForm->submissions()->count())->toBe(0);
})->with([false, true]);

it('does not lose accepted phone-dependent answers during full or partial storage', function (bool $hidden, bool $partial) {
    $properties = scopedHiddenSourceProperties([
        'id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number',
        'hidden' => $hidden, 'prefill' => 'IL+972501234567',
    ]);
    $condition = &$properties[2]['repeater']['fields'][1]['show_when']['conditions']['children'][0]['value'];
    $condition['operator'] = 'starts_with';
    $condition['value'] = '+972';
    $this->scopedForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'phone' => $hidden ? null : 'IL+972501234567',
        'lines' => [['anchor' => 'present', 'detail' => 'keep']],
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' => 'Test respondent',
        'is_partial' => $partial,
        'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data)->toMatchArray([
        'phone' => '+972501234567', 'lines' => [['anchor' => 'present', 'detail' => 'keep']],
    ]);
})->with([false, true])->with([false, true]);

it('ignores the phone picker country marker but preserves simple-text phone semantics', function (bool $simple) {
    $properties = scopedHiddenSourceProperties([
        'id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number', 'use_simple_text_input' => $simple,
    ]);
    $condition = &$properties[2]['repeater']['fields'][1]['show_when']['conditions']['children'][0]['value'];
    $condition['operator'] = 'starts_with';
    $condition['value'] = 'IL';
    $this->scopedForm->update(['properties' => $properties]);
    $response = $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'phone' => 'IL+972501234567', 'lines' => [['anchor' => 'present']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ]);
    if ($simple) {
        $response->assertUnprocessable()->assertJsonValidationErrors('lines.0.detail');
    } else {
        $response->assertSuccessful();
        expect($this->scopedForm->submissions()->sole()->data)->toMatchArray([
            'phone' => '+972501234567', 'lines' => [['anchor' => 'present']],
        ]);
    }
})->with([false, true]);

it('does not turn malformed partial phone input into a different condition source during storage', function () {
    $properties = scopedHiddenSourceProperties(['id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number']);
    $condition = &$properties[2]['repeater']['fields'][1]['show_when']['conditions']['children'][0]['value'];
    $condition['operator'] = 'starts_with';
    $condition['value'] = '+972';
    $this->scopedForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'phone' => 'ILIL+972501234567', 'lines' => [['anchor' => 'present', 'detail' => 'stale']],
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' => 'Test respondent', 'is_partial' => true, 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data)->toMatchArray([
        'phone' => 'ILIL+972501234567', 'lines' => [['anchor' => 'present']],
    ]);
});

it('uses hidden scalar defaults before applying conditional required rules', function (mixed $empty) {
    $this->scopedForm->update(['properties' => scopedHiddenSourceProperties([
        'id' => 'limit', 'name' => 'Limit', 'type' => 'number', 'hidden' => true, 'prefill' => 100,
    ])]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'limit' => $empty, 'lines' => [['anchor' => 'present']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('lines.0.detail');
    expect($this->scopedForm->submissions()->count())->toBe(0);
})->with(['null' => [null], 'empty string' => [''], 'empty array' => [[]]]);

it('keeps accepted child values and canonical hidden sources through full and partial storage', function (bool $partial) {
    $this->scopedForm->update(['properties' => scopedHiddenSourceProperties([
        'id' => 'limit', 'name' => 'Limit', 'type' => 'number', 'hidden' => true, 'prefill' => 100,
    ])]);
    $response = $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'limit' => null, 'lines' => [['anchor' => 'present', 'detail' => 'keep']], 'is_partial' => $partial,
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' => 'Test respondent', 'expected_form_revision' => $this->scopedForm->definition_revision,
    ]);
    $this->assertTrue($response->isSuccessful(), $response->getContent());
    $data = $this->scopedForm->submissions()->sole()->data;
    expect($data['limit'])->toEqual(100)
        ->and($data['lines'][0]['detail'])->toBe('keep');
})->with([false, true]);

it('keeps meaningful zero and false sources instead of replacing them with defaults', function (string $type, mixed $value, mixed $prefill) {
    $this->scopedForm->update(['properties' => scopedHiddenSourceProperties([
        'id' => 'limit', 'name' => 'Limit', 'type' => $type, 'hidden' => true, 'prefill' => $prefill,
    ])]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'limit' => $value, 'lines' => [['anchor' => 'present', 'detail' => 'keep']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data['limit'])->toBe($value);
})->with([
    'zero' => ['number', 0, 100],
    'false' => ['checkbox', false, true],
]);

it('resolves a hidden today source before validating a dependent item', function () {
    $this->travelTo(\Carbon\Carbon::parse('2026-09-14 15:34:00', 'UTC'));
    $this->scopedForm->update(['properties' => scopedHiddenSourceProperties([
        'id' => 'invoice_date', 'name' => 'Invoice date', 'type' => 'date', 'hidden' => true, 'prefill_today' => true,
    ])]);
    $response = $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'invoice_date' => null, 'lines' => [['anchor' => 'present']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ]);
    $response->assertUnprocessable()->assertJsonValidationErrors('lines.0.detail');
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'invoice_date' => null, 'lines' => [['anchor' => 'present', 'detail' => 'keep']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data)->toMatchArray([
        'invoice_date' => '2026-09-14',
        'lines' => [['anchor' => 'present', 'detail' => 'keep']],
    ]);
});

it('uses the same hidden scalar defaults before a direct storage job prunes items', function () {
    $this->scopedForm->update(['properties' => scopedHiddenSourceProperties([
        'id' => 'limit', 'name' => 'Limit', 'type' => 'number', 'hidden' => true, 'prefill' => 100,
    ])]);
    $job = new StoreFormSubmissionJob($this->scopedForm, [
        'limit' => null, 'lines' => [['anchor' => 'present', 'detail' => 'keep']],
    ]);
    $job->handle();
    expect($job->getProcessedData())->toMatchArray([
        'limit' => 100, 'lines' => [['anchor' => 'present', 'detail' => 'keep']],
    ]);
});

it('uses canonical hidden defaults through a calculated form-level condition source', function () {
    $properties = scopedHiddenSourceProperties([
        'id' => 'limit', 'name' => 'Limit', 'type' => 'number', 'hidden' => true, 'prefill' => 100,
    ]);
    $properties[] = ['id' => 'derived', 'name' => 'Derived', 'type' => 'computed', 'formula' => '{limit} * 2'];
    $properties[2]['repeater']['fields'][1]['show_when']['conditions']['children'][0] = [
        'identifier' => 'derived', 'value' => [
            'property_meta' => ['id' => 'derived', 'type' => 'computed', 'scope' => 'form'],
            'operator' => 'greater_than', 'value' => 100,
        ],
    ];
    $this->scopedForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'limit' => null, 'lines' => [['anchor' => 'present']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('lines.0.detail');
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        'limit' => null, 'lines' => [['anchor' => 'present', 'detail' => 'keep']], 'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data)->toMatchArray([
        'limit' => 100, 'derived' => 200, 'lines' => [['anchor' => 'present', 'detail' => 'keep']],
    ]);
});

it('prunes inactive answers before persisting full or partial submissions and snapshots', function (bool $partial) {
    $form = $this->scopedForm;
    $options = $form->properties[4]['repeater']['fields'][3]['select']['options'];
    $this->postJson(route('forms.answer', $form->slug), [
        ...$this->scopedFixture['answers'], 'is_partial' => $partial, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    expect($submission->data['lines'])->toEqual(array_column($this->scopedFixture['states'], 'values'))
        ->and($submission->status)->toBe($partial ? FormSubmission::STATUS_PARTIAL : FormSubmission::STATUS_COMPLETED)
        ->and($submission->data['month'])->toEqual(12)
        ->and($submission->meta['computed']['values']['lines'])->toEqual($submission->data['lines'])
        ->and($submission->meta[RepeaterSnapshot::META_KEY]['groups']['lines']['fields'][0]['name'])->toBe('Subcategory')
        ->and($form->fresh()->properties[4]['repeater']['fields'][3]['select']['options'])->toBe($options);
})->with([false, true]);

it('requires a conditional child only in the entries where it is active', function () {
    $answers = $this->scopedFixture['answers'];
    unset($answers['lines'][0]['subcategory']);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), $answers + ['expected_form_revision' => $this->scopedForm->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('lines.0.subcategory');
    $answers['lines'][0]['category'] = 'Travel';
    $this->postJson(route('forms.answer', $this->scopedForm->slug), $answers + ['expected_form_revision' => $this->scopedForm->definition_revision])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data['lines'][0])->not->toHaveKey('subcategory');
});

it('does not allow an inactive-only item or forged hidden calculation to satisfy the group minimum', function () {
    $properties = $this->scopedForm->properties;
    $properties[4]['required'] = true;
    $properties[4]['repeater']['fields'][] = ['id' => 'constant', 'name' => 'Constant', 'type' => 'computed', 'hidden' => true, 'formula' => '42'];
    $this->scopedForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [
        ...$this->scopedFixture['answers'],
        'lines' => [['subcategory' => 'stale', 'detail' => 'stale', 'report' => 999, 'constant' => 42]],
        'expected_form_revision' => $this->scopedForm->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('lines');
    expect($this->scopedForm->submissions()->count())->toBe(0);
});

it('does not allow forged archived child answers to satisfy a required list', function () {
    $form = $this->createForm($this->scopedForm->creator, $this->scopedForm->workspace, [
        'properties' => [[
            'id' => 'lines',
            'name' => 'Lines',
            'type' => 'repeater',
            'required' => true,
            'min_entries' => 1,
            'repeater' => [
                'version' => 2,
                'fields' => [
                    ['id' => 'detail', 'name' => 'Detail', 'type' => 'text'],
                    ['id' => 'old_note', 'name' => 'Old note', 'type' => 'text'],
                ],
            ],
        ]],
    ]);
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form),
        'properties' => [[
            'id' => 'lines',
            'name' => 'Lines',
            'type' => 'repeater',
            'required' => true,
            'min_entries' => 1,
            'repeater' => [
                'version' => 2,
                'fields' => [
                    ['id' => 'detail', 'name' => 'Detail', 'type' => 'text'],
                ],
            ],
        ]],
        'repeater_contract_version' => 2,
    ])->assertSuccessful();
    expect($form->fresh()->properties[0]['repeater']['removed_fields'][0]['id'])->toBe('old_note');

    $this->postJson(route('forms.answer', $form->slug), [
        'lines' => [['old_note' => 'forged archived answer']], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('lines');

    expect($form->submissions()->count())->toBe(0);
});

it('keeps partial required cells optional but still removes inactive values', function () {
    $answers = $this->scopedFixture['answers'];
    unset($answers['lines'][0]['subcategory'], $answers['lines'][0]['amount']);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [...$answers, 'is_partial' => true, 'expected_form_revision' => $this->scopedForm->definition_revision])->assertSuccessful();
    $entry = $this->scopedForm->submissions()->sole()->data['lines'][0];
    expect($entry)->not->toHaveKey('detail')
        ->and($entry['report'])->toBeNull();
});

it('resumes a partial response and prunes answers that stopped applying without replaying old values', function () {
    $form = $this->scopedForm;
    $response = $this->postJson(route('forms.answer', $form->slug), [
        ...$this->scopedFixture['answers'], 'is_partial' => true, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    $answers = $this->scopedFixture['answers'];
    $answers['lines'][0]['category'] = 'Travel';
    $this->postJson(route('forms.answer', $form->slug), [
        ...$answers,
        'submission_hash' => $response->json('submission_hash'),
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $response->json('submission_revision'),
    ])->assertSuccessful();
    expect($form->submissions()->count())->toBe(1)
        ->and($submission->fresh()->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($submission->fresh()->data['lines'][0])->not->toHaveKey('subcategory');
});

it('prunes authorized response edits while preserving the original display snapshot', function (string $mode) {
    $form = $this->scopedForm;
    $response = $this->postJson(route('forms.answer', $form->slug), $this->scopedFixture['answers'] + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->sole();
    $snapshot = $submission->meta[RepeaterSnapshot::META_KEY];
    $answers = $this->scopedFixture['answers'];
    $answers['lines'][0]['category'] = 'Travel';
    if ($mode === 'owner') {
        $this->putJson(route('open.forms.submissions.update', ['form' => $form, 'submission_id' => $submission->id]), $answers + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    } else {
        $this->actingAsGuest();
        $this->postJson(route('forms.answer', $form->slug), [
            ...$answers,
            'submission_id' => $response->json('submission_id'),
            'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $response->json('submission_revision'),
        ])->assertSuccessful();
    }
    expect($submission->fresh()->data['lines'][0])->not->toHaveKey('subcategory')
        ->and($submission->fresh()->meta[RepeaterSnapshot::META_KEY])->toBe($snapshot)
        ->and($form->submissions()->count())->toBe(1);
})->with(['owner', 'public']);

it('uses canonical active answers for storage jobs and outbound payloads even without a request', function () {
    $job = new StoreFormSubmissionJob($this->scopedForm, $this->scopedFixture['answers']);
    $job->handle();
    $submission = $this->scopedForm->submissions()->findOrFail($job->submissionId);
    expect($submission->data['lines'])->toEqual(array_column($this->scopedFixture['states'], 'values'))
        ->and($job->getProcessedData()['lines'])->toEqual($submission->data['lines']);
});

it('does not trust archived child values on a new direct storage job', function () {
    $properties = [[
        'id' => 'lines',
        'name' => 'Lines',
        'type' => 'repeater',
        'repeater' => [
            'fields' => [
                ['id' => 'detail', 'name' => 'Detail', 'type' => 'text'],
            ],
            'removed_fields' => [
                ['id' => 'retired', 'name' => 'Retired', 'type' => 'text'],
            ],
        ],
    ]];
    $this->scopedForm->update(['properties' => $properties]);

    $job = new StoreFormSubmissionJob($this->scopedForm, [
        'lines' => [['detail' => 'new line', 'retired' => 'forged historical value']],
    ]);
    $job->handle();

    expect($this->scopedForm->submissions()->findOrFail($job->submissionId)->data['lines'])
        ->toBe([['detail' => 'new line']]);
});

it('persists zero and false custom choices without adding shared respondent suggestions', function (mixed $choice) {
    $properties = [[
        'id' => 'lines', 'name' => 'Lines', 'type' => 'repeater', 'required' => true,
        'repeater' => ['fields' => [[
            'id' => 'choice', 'name' => 'Choice', 'type' => 'select', 'allow_creation' => true,
            'select' => ['options' => [['id' => 'existing', 'name' => 'Existing']]],
        ]]],
    ]];
    $this->scopedForm->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $this->scopedForm->slug), ['lines' => [['choice' => $choice]], 'expected_form_revision' => $this->scopedForm->definition_revision])->assertSuccessful();
    expect($this->scopedForm->submissions()->sole()->data['lines'])->toBe([['choice' => $choice]])
        ->and($this->scopedForm->fresh()->properties)->toBe($properties);
})->with(['zero' => [0], 'false' => [false], 'unicode' => ['קטגוריה חדשה']]);

it('rejects malformed, oversized and payment-card custom choices for both save modes', function (mixed $choice, bool $partial) {
    $answers = $this->scopedFixture['answers'];
    $answers['lines'][0]['category'] = $choice;
    $this->postJson(route('forms.answer', $this->scopedForm->slug), [...$answers, 'is_partial' => $partial, 'expected_form_revision' => $this->scopedForm->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('lines.0.category');
    expect($this->scopedForm->submissions()->count())->toBe(0);
})->with([
    'array' => [['new']],
    'empty array' => [[]],
    'object' => [['name' => 'new']],
    'too long' => [str_repeat('א', 1001)],
    'payment card' => ['4242 4242 4242 4242'],
])->with([false, true]);

it('does not permit stale clients to silently erase versioned capabilities', function () {
    $form = $this->scopedForm;
    $properties = $form->properties;
    unset($properties[4]['repeater']['fields'][3]['allow_creation']);
    $response = $this->putJson(route('open.forms.update', $form), [...formDefinitionWriteData($form), 'properties' => $properties])
        ->assertUnprocessable()->assertJsonValidationErrors('properties');
    expect($form->fresh()->properties[4]['repeater']['fields'][3]['allow_creation'])->toBeTrue()
        ->and($response->json('errors.properties.0'))->toContain('טענו מחדש את העורך', 'כדי לא לאבד');

    $properties[4]['repeater']['fields'][3]['allow_creation'] = false;
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => $properties, 'repeater_contract_version' => 2,
    ])->assertSuccessful();
    expect($form->fresh()->properties[4]['repeater']['fields'][3]['allow_creation'])->toBeFalse();
});

it('keeps the contract on Basic through save, reload and duplication and clears hidden required flags', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAsGuest();
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $properties = $this->scopedFixture['properties'];
    $properties[] = ['id' => 'internal_note', 'name' => 'Internal note', 'type' => 'text', 'hidden' => true, 'required' => true];
    $properties[4]['repeater']['fields'][5]['required'] = true;
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => $properties, 'repeater_contract_version' => 2,
    ])->assertSuccessful();
    $saved = $form->fresh()->properties;
    expect($saved[4]['repeater']['fields'][5]['required'])->toBeFalse()
        ->and($saved[5]['required'] ?? false)->toBeFalse()
        ->and($saved[4]['repeater']['fields'][3]['allow_creation'])->toBeTrue()
        ->and($saved[4]['repeater']['fields'][0]['show_when'])->toBe($properties[4]['repeater']['fields'][0]['show_when']);
    $copy = $this->postJson(route('open.forms.duplicate', $form), ['expected_revision' => $form->fresh()->definition_revision])->assertSuccessful();
    expect(Form::findOrFail($copy->json('new_form.id'))->properties)->toBe($saved);
});

it('refuses unsupported new child settings and unscoped conditions with useful paths', function () {
    $form = $this->scopedForm;
    $properties = $form->properties;
    $properties[4]['repeater']['fields'][3]['allow_other'] = true;
    unset($properties[4]['repeater']['fields'][0]['show_when']['conditions']['value']['property_meta']['scope']);
    $response = $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => $properties, 'repeater_contract_version' => 2,
    ])->assertUnprocessable()->assertJsonValidationErrors([
        'properties.4.repeater.fields.3.allow_other',
        'properties.4.repeater.fields.0.show_when',
    ]);
    expect($response->json('errors')['properties.4.repeater.fields.0.show_when'][0])
        ->toContain('בחרו שדה קיים', 'מהפריט הנוכחי או מהטופס');
});

it('rejects malformed child definitions without repairing unknown input or raising server errors', function (Closure $change, string $path) {
    $form = $this->scopedForm;
    $properties = $form->properties;
    $change($properties[4]);
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => $properties, 'repeater_contract_version' => 2,
    ])->assertUnprocessable()->assertJsonValidationErrors('properties.4.' . $path);
})->with([
    'unknown version' => [fn (&$group) => $group['repeater']['version'] = 'future', 'repeater.version'],
    'array id' => [fn (&$group) => $group['repeater']['fields'][0]['id'] = [], 'repeater.fields.0.id'],
    'array name' => [fn (&$group) => $group['repeater']['fields'][0]['name'] = [], 'repeater.fields.0.name'],
    'boolean condition' => [fn (&$group) => $group['repeater']['fields'][0]['show_when'] = false, 'repeater.fields.0.show_when'],
    'array formula' => [fn (&$group) => $group['repeater']['fields'][5]['formula'] = [], 'repeater.fields.5.formula'],
    'empty comparison ref' => [function (&$group) {
        $group['repeater']['fields'][0]['show_when']['conditions']['value']['value'] = ['field_ref' => ['id' => '', 'type' => 'select', 'scope' => 'form']];
    }, 'repeater.fields.0.show_when'],
]);

it('stores valid calculations when excess raw cells are entirely inactive', function () {
    $form = $this->scopedForm;
    $fixture = $this->scopedFixture;
    $showWhen = ['version' => 1, 'conditions' => ['identifier' => 'category', 'value' => [
        'property_meta' => ['id' => 'category', 'type' => 'select', 'scope' => 'form'],
        'operator' => 'equals', 'value' => 'Root A',
    ]]];
    $other = ['id' => 'other', 'name' => 'Other', 'type' => 'repeater', 'max_entries' => 100, 'repeater' => ['fields' => array_map(fn ($i) => [
        'id' => 'f' . $i, 'name' => 'Field ' . $i, 'type' => 'text', 'show_when' => $showWhen,
    ], range(0, 9))]];
    $form->update(['properties' => [...$fixture['properties'], $other]]);
    $this->postJson(route('forms.answer', $form->slug), [
        ...$fixture['answers'], 'category' => 'Root B', 'other' => array_fill(0, 100, ['f0' => 'inactive']), 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $data = $form->submissions()->sole()->data;
    expect(array_column($data['lines'], 'report'))->toEqual([-100, -100, -100])
        ->and($data)->not->toHaveKey('other');
});

it('bounds raw evaluation and effective cell totals before persistence', function (bool $rawOverflow) {
    $form = $this->scopedForm;
    $other = ['id' => 'other', 'name' => 'Other', 'type' => 'repeater', 'max_entries' => 100, 'repeater' => ['fields' => array_map(fn ($i) => [
        'id' => 'f' . $i, 'name' => 'Field ' . $i, 'type' => 'text',
    ], range(0, 9))]];
    $form->update(['properties' => [...$form->properties, $other]]);
    $this->postJson(route('forms.answer', $form->slug), [
        ...$this->scopedFixture['answers'], 'other' => array_fill(0, $rawOverflow ? 1001 : 100, ['f0' => 'active']), 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('other');
    expect($form->submissions()->count())->toBe(0);
})->with([false, true]);

it('explains an inactive required list and recovers without bypassing its explicit minimum', function (bool $partial) {
    $form = $this->scopedForm;
    $properties = $form->properties;
    $properties[4]['required'] = true;
    $properties[4]['min_entries'] = 2;
    $properties[4]['total_field'] = null;
    $properties[4]['total_must_equal'] = null;
    $properties[4]['repeater']['fields'] = [
        ['id' => 'detail', 'name' => 'פירוט', 'type' => 'text', 'show_when' => ['version' => 1, 'conditions' => [
            'identifier' => 'category',
            'value' => ['property_meta' => ['id' => 'category', 'type' => 'select', 'scope' => 'form'], 'operator' => 'equals', 'value' => 'Root A'],
        ]]],
        ['id' => 'report', 'name' => 'דוח', 'type' => 'computed', 'hidden' => true, 'formula' => '1'],
    ];
    $form->update(['properties' => $properties]);
    $answers = [...$this->scopedFixture['answers'], 'category' => 'Root B', 'lines' => [['detail' => 'stale', 'report' => 999]]];
    $response = $this->postJson(route('forms.answer', $form->slug), [...$answers, 'is_partial' => $partial, 'expected_form_revision' => $form->definition_revision]);
    if ($partial) {
        $response->assertSuccessful();
        $submission = $form->submissions()->sole();
        expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL)
            ->and($submission->data['lines'] ?? [])->toBe([]);
        return;
    }
    $response->assertUnprocessable()->assertJsonValidationErrors('lines');
    expect($response->json('errors.lines.0'))->toContain('2 פריטים', 'כרגע אין בה שאלות', 'שנו תשובה')
        ->and($form->submissions()->count())->toBe(0);
    foreach ([null, ''] as $empty) {
        $emptyResponse = $this->postJson(route('forms.answer', $form->slug), [...$answers, 'lines' => $empty, 'expected_form_revision' => $form->definition_revision])
            ->assertUnprocessable()->assertJsonValidationErrors('lines');
        expect($emptyResponse->json('errors.lines.0'))->toContain('כרגע אין בה שאלות', 'שנו תשובה');
    }
    $missing = $answers;
    unset($missing['lines']);
    $missingResponse = $this->postJson(route('forms.answer', $form->slug), $missing + ['expected_form_revision' => $form->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('lines');
    expect($missingResponse->json('errors.lines.0'))->toContain('כרגע אין בה שאלות', 'שנו תשובה');
    $answers['category'] = 'Root A';
    $answers['lines'] = [['detail' => 'First']];
    $this->postJson(route('forms.answer', $form->slug), $answers + ['expected_form_revision' => $form->definition_revision])->assertUnprocessable()->assertJsonValidationErrors('lines');
    $answers['lines'][] = ['detail' => 'Second'];
    $this->postJson(route('forms.answer', $form->slug), $answers + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    expect($form->submissions()->sole()->data['lines'])->toHaveCount(2)
        ->and($form->fresh()->properties[4]['required'])->toBeTrue()
        ->and($form->fresh()->properties[4]['min_entries'])->toBe(2);
})->with([false, true]);

it('bounds raw work and bytes even when every extra item will become inactive', function (string $limit, bool $partial) {
    $form = $this->scopedForm;
    $properties = $form->properties;
    $answers = [...$this->scopedFixture['answers'], 'category' => 'Root B', 'is_partial' => $partial];
    $groups = $limit === 'rows' ? 10 : 1;
    for ($index = 0; $index < $groups; $index++) {
        $id = 'overflow_' . $index;
        $properties[] = [
            'id' => $id, 'name' => 'פריטים נוספים', 'type' => 'repeater', 'max_entries' => 100,
            'repeater' => ['fields' => [[
                'id' => 'note', 'name' => 'פירוט', 'type' => 'text',
                'show_when' => ['version' => 1, 'conditions' => [
                    'identifier' => 'category',
                    'value' => ['property_meta' => ['id' => 'category', 'type' => 'select', 'scope' => 'form'], 'operator' => 'equals', 'value' => 'Root A'],
                ]],
            ]]],
        ];
        $answers[$id] = $limit === 'rows'
            ? array_fill(0, 100, ['note' => 'inactive'])
            : [['note' => str_repeat('x', RepeaterSchema::MAX_BYTES_PER_SUBMISSION + 1)]];
    }
    $form->update(['properties' => $properties]);
    $this->postJson(route('forms.answer', $form->slug), $answers + ['expected_form_revision' => $form->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('overflow_' . ($groups - 1));
    expect($form->submissions()->count())->toBe(0);
})->with(['rows', 'bytes'])->with([false, true]);
