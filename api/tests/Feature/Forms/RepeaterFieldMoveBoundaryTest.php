<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\RepeaterFieldMoveGuard;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;

function moveBoundaryProperties(array $properties): array
{
    $source = collect($properties)->firstWhere('id', 'amount');
    return array_values(array_map(
        fn ($field) => $field['id'] === 'lines'
            ? [...$field, 'repeater' => [...$field['repeater'], 'fields' => [...$field['repeater']['fields'], $source]]]
            : $field,
        array_filter($properties, fn ($field) => $field['id'] !== 'amount'),
    ));
}

beforeEach(function () {
    config(['formy.computed_fields' => true, 'formy.repeatable_groups.enabled' => true]);
    Queue::fake();
    Http::fake();
    $user = $this->createUserOnTier('basic');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $this->moveForm = $this->createForm($user, $workspace, ['properties' => [
        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
        ['id' => 'lines', 'name' => 'פריטים', 'type' => 'repeater', 'repeater' => ['fields' => [
            ['id' => 'detail', 'name' => 'תיאור', 'type' => 'text'],
        ]]],
    ]]);
});

it('saves safe moves on Basic without rewriting historical answer paths, including saved undo and redo', function () {
    $form = $this->moveForm;
    $original = $form->properties;
    $this->postJson(route('forms.answer', $form->slug), ['amount' => 100, 'lines' => [['detail' => 'פריט קודם']], 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();
    Queue::assertPushed(StoreFormSubmissionJob::class, 1);
    Queue::pushed(StoreFormSubmissionJob::class)->last()->handle();
    $submission = $form->submissions()->sole();
    $oldData = $submission->data;
    $oldMeta = $submission->meta;
    $moved = moveBoundaryProperties($original);
    foreach ([$moved, $original, $moved] as $properties) {
        $this->putJson(route('open.forms.update', $form), [
            ...formDefinitionWriteData($form->fresh()), 'properties' => $properties, 'repeater_contract_version' => 2,
        ])->assertSuccessful();
        expect($submission->fresh()->data)->toBe($oldData)
            ->and($submission->fresh()->meta)->toBe($oldMeta);
    }
    $saved = $form->fresh();
    expect(collect($saved->properties)->pluck('id')->all())->not->toContain('amount')
        ->and($saved->properties[0]['repeater']['fields'][1]['id'])->toBe('amount')
        ->and(collect($saved->removed_properties)->pluck('id')->all())->toContain('amount')
        ->and($submission->fresh()->data['amount'])->toEqual(100);
    $this->postJson(route('forms.answer', $saved->slug), ['amount' => 999, 'lines' => [['detail' => 'פריט חדש', 'amount' => 25]], 'expected_form_revision' => $saved->definition_revision])
        ->assertSuccessful();
    Queue::assertPushed(StoreFormSubmissionJob::class, 2);
    Queue::pushed(StoreFormSubmissionJob::class)->last()->handle();
    $new = $form->submissions()->orderByDesc('id')->first();
    expect($new->data)->not->toHaveKey('amount')
        ->and($new->data['lines'][0]['amount'])->toEqual(25);
});

it('keeps a moved historical root answer locked while editing unrelated item answers', function (string $mode, mixed $originalValue) {
    $form = $this->moveForm;
    $originalProperties = $form->properties;
    if (is_bool($originalValue)) {
        $originalProperties[0]['type'] = 'checkbox';
    }
    $form->update(['editable_submissions' => true, 'properties' => $originalProperties]);
    $response = $this->postJson(route('forms.answer', $form->slug), [
        'amount' => $originalValue, 'lines' => [['detail' => 'Original detail']], 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    $meta = $submission->meta;
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form->fresh()), 'properties' => moveBoundaryProperties($form->properties),
        'repeater_contract_version' => 2,
    ])->assertSuccessful();
    $form->refresh();
    $answers = ['amount' => 999, 'lines' => [['detail' => 'Corrected detail']]];
    if ($mode === 'owner') {
        $this->putJson(route('open.forms.submissions.update', [
            'form' => $form, 'submission_id' => $submission->id,
        ]), $answers + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    } elseif ($mode === 'public') {
        $this->actingAsGuest();
        $this->postJson(route('forms.answer', $form->slug), [
            ...$answers, 'submission_id' => $response->json('submission_id'),
            'expected_submission_revision' => $response->json('submission_revision'),
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();
    } else {
        StoreFormSubmissionJob::forOwner(
            $form->creator,
            $submission,
            $form->definition_revision,
            $submission->submission_revision,
            $answers,
        )->handle();
    }
    expect($submission->refresh()->data)->toBe([
        'amount' => $originalValue, 'lines' => [['detail' => 'Corrected detail']],
    ])->and($submission->meta)->toBe($meta)
        ->and($form->submissions()->count())->toBe(1);
})->with(['owner', 'public', 'direct'])->with([100, 0, false]);

it('retains the original root value through partial saves and completion after a move', function () {
    $form = $this->moveForm;
    $referenceId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    $form->update([
        'enable_partial_submissions' => true,
        'properties' => [...$form->properties, ['id' => $referenceId, 'name' => 'Reference', 'type' => 'text']],
    ]);
    $response = $this->postJson(route('forms.answer', $form->slug), [
        'amount' => 100, 'lines' => [['detail' => 'Original detail']], $referenceId => 'Reference', 'is_partial' => true, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => moveBoundaryProperties($form->properties), 'repeater_contract_version' => 2,
    ])->assertSuccessful();
    $form->refresh();
    foreach ([true, false] as $partial) {
        $response = $this->postJson(route('forms.answer', $form->slug), [
            'amount' => 999, 'lines' => [['detail' => 'Corrected detail']], $referenceId => 'Reference',
            'is_partial' => $partial, 'submission_hash' => $response->json('submission_hash'), 'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $response->json('submission_revision'),
        ])->assertSuccessful();
        Queue::assertNotPushed(StoreFormSubmissionJob::class);
        expect($submission->refresh()->data['amount'])->toBe(100)
            ->and($submission->data['lines'])->toBe([['detail' => 'Corrected detail']]);
    }
    expect($form->submissions()->count())->toBe(1)
        ->and($submission->status)->toBe(\App\Models\Forms\FormSubmission::STATUS_COMPLETED);
});

it('preserves archived root answers after the destination list is removed', function () {
    $form = $this->moveForm;
    $form->update(['editable_submissions' => true]);
    $this->postJson(route('forms.answer', $form->slug), [
        'amount' => 100, 'lines' => [['detail' => 'Original detail']], 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => moveBoundaryProperties($form->properties), 'repeater_contract_version' => 2,
    ])->assertSuccessful();
    $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form->fresh()),
        'properties' => [['id' => 'note', 'name' => 'Note', 'type' => 'text']], 'repeater_contract_version' => 2,
    ])->assertSuccessful();
    $form->refresh();
    $this->putJson(route('open.forms.submissions.update', [
        'form' => $form, 'submission_id' => $submission->id,
    ]), ['amount' => 999, 'lines' => [['detail' => 'Forged']], 'note' => 'New note', 'expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    expect($submission->refresh()->data)->toBe([
        'amount' => 100, 'lines' => [['detail' => 'Original detail']], 'note' => 'New note',
    ]);
});

it('allows editing the root value again after a saved move is undone', function () {
    $form = $this->moveForm;
    $original = $form->properties;
    $form->update(['editable_submissions' => true]);
    $this->postJson(route('forms.answer', $form->slug), [
        'amount' => 100, 'lines' => [['detail' => 'Original detail']], 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    foreach ([moveBoundaryProperties($original), $original] as $properties) {
        $this->putJson(route('open.forms.update', $form), [
            ...formDefinitionWriteData($form->fresh()), 'properties' => $properties, 'repeater_contract_version' => 2,
        ])->assertSuccessful();
    }
    $form->refresh();
    $this->putJson(route('open.forms.submissions.update', [
        'form' => $form, 'submission_id' => $submission->id,
    ]), ['amount' => 200, 'lines' => [['detail' => 'Corrected detail']], 'expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertSuccessful();
    expect($submission->refresh()->data['amount'])->toBe(200);
});

it('rejects a move while a named scalar consumer remains', function (array $consumer) {
    $form = $this->moveForm;
    $form->update(['properties' => [...$form->properties, $consumer]]);
    $before = $form->properties;
    $response = $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => moveBoundaryProperties($before), 'repeater_contract_version' => 2,
    ])->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.1');
    expect($response->json('errors')['properties.0.repeater.fields.1'][0])->toContain('סכום', $consumer['name'], 'לפני ההעברה')
        ->and($form->fresh()->properties)->toBe($before);
})->with([
    'calculation' => [['id' => 'double', 'name' => 'סכום כפול', 'type' => 'computed', 'formula' => '{amount} * 2']],
    'help mention' => [['id' => 'note', 'name' => 'הערה', 'type' => 'text', 'help' => 'הסכום הוא {amount}']],
]);

it('checks nested persisted mappings even when the integration is inactive and omitted by the client', function () {
    $form = $this->moveForm;
    $before = $form->properties;
    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => ['mapping' => ['destination' => ['field_id' => 'amount']]],
    ]);
    $mapping = $integration->getRawOriginal('data');
    $response = $this->putJson(route('open.forms.update', $form), [
        ...formDefinitionWriteData($form), 'properties' => moveBoundaryProperties($before),
        'repeater_contract_version' => 2, 'integrations' => [],
    ])->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.1');
    expect($response->json('errors')['properties.0.repeater.fields.1'][0])->toContain('Webhook', 'גם אם החיבור מושהה')
        ->and($form->fresh()->properties)->toBe($before)
        ->and($integration->fresh()->getRawOriginal('data'))->toBe($mapping);
    Http::assertNothingSent();
});

it('checks persisted custom code omitted by the client and allows an explicit removal before moving', function () {
    $form = $this->moveForm;
    $form->update(['custom_code' => '#field-amount { display: block; }']);
    $before = $form->properties;
    $payload = [...formDefinitionWriteData($form), 'properties' => moveBoundaryProperties($before), 'repeater_contract_version' => 2];
    unset($payload['custom_code']);
    $response = $this->putJson(route('open.forms.update', $form), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.1');
    expect($response->json('errors')['properties.0.repeater.fields.1'][0])->toContain('הגדרות הטופס', 'לפני ההעברה')
        ->and($form->fresh()->properties)->toBe($before);
    $this->putJson(route('open.forms.update', $form), [...$payload, 'custom_code' => ''])->assertSuccessful();
    expect(collect($form->fresh()->properties)->pluck('id')->all())->not->toContain('amount');
});

it('does not expose dependency or integration inventories before authorization', function () {
    $form = $this->moveForm;
    $before = $form->properties;
    $guard = Mockery::mock(RepeaterFieldMoveGuard::class)->makePartial();
    $guard->shouldNotReceive('violations');
    $this->app->instance(RepeaterFieldMoveGuard::class, $guard);
    $this->actingAsGuest();
    $this->actingAsUser($this->createUserOnTier('basic'));
    $this->putJson(route('open.forms.update', $form), [
        ...$form->toArray(), 'properties' => moveBoundaryProperties($before), 'repeater_contract_version' => 2,
    ])->assertForbidden();
    expect($form->fresh()->properties)->toBe($before);
});
