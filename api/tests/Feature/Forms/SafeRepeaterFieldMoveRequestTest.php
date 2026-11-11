<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Integration\FormIntegration;
use Illuminate\Support\Facades\Queue;

function safeMoveRequestProperties(): array
{
    return [
        ['id' => 'move_source', 'name' => 'סכום להעברה', 'type' => 'number', 'required' => false, 'hidden' => false],
        [
            'id' => 'move_items', 'name' => 'רשימת פריטים', 'type' => 'repeater',
            'min_entries' => 1, 'max_entries' => 3,
            'repeater' => ['fields' => [
                ['id' => 'move_existing', 'name' => 'תיאור פריט', 'type' => 'text'],
            ]],
        ],
    ];
}

function safeMoveRequestPayload($form, array $properties): array
{
    return array_replace(formDefinitionWriteData($form), [
        'workspace_id' => $form->workspace_id,
        'repeater_contract_version' => 2,
        'properties' => $properties,
    ]);
}

function safeMovedRequestProperties(array $properties): array
{
    $source = collect($properties)->firstWhere('id', 'move_source');

    return array_values(array_map(function ($property) use ($source) {
        if ($property['id'] === 'move_items') {
            $property['repeater']['version'] = 2;
            $property['repeater']['fields'][] = $source;
        }

        return $property;
    }, array_filter($properties, fn ($property) => $property['id'] !== 'move_source')));
}

beforeEach(function () {
    config(['formy.computed_fields' => true, 'formy.repeatable_groups.enabled' => true]);
    Queue::fake();
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $this->moveForm = $this->createForm($user, $workspace, [
        'properties' => safeMoveRequestProperties(),
    ]);
});

it('saves a remembered top-level field moved into a repeater after browser saving is cleared', function (string $type) {
    $form = $this->moveForm;
    $properties = $form->properties;
    $properties[0]['type'] = $type;
    $properties[0]['remember_on_device'] = true;
    $form->update(['properties' => $properties]);
    $moved = safeMovedRequestProperties($properties);
    unset($moved[0]['repeater']['fields'][1]['remember_on_device']);

    $this->putJson(route('open.forms.update', $form), safeMoveRequestPayload($form, $moved))
        ->assertSuccessful()
        ->assertJsonMissingPath('form.properties.0.repeater.fields.1.remember_on_device');

    expect($form->fresh()->properties[0]['repeater']['fields'][1])
        ->toMatchArray(['id' => 'move_source', 'type' => $type])
        ->not->toHaveKey('remember_on_device');
})->with(['text', 'email', 'phone_number']);

it('refuses a move while named form content still consumes the old scalar', function () {
    $form = $this->moveForm;
    $properties = [
        ...$form->properties,
        [
            'id' => 'dependent_help', 'name' => 'הערה תלויה', 'type' => 'text',
            'help' => '<span mention-field-id="move_source">סכום</span>',
        ],
    ];
    $form->update(['properties' => $properties]);

    $response = $this->putJson(route('open.forms.update', $form), safeMoveRequestPayload(
        $form,
        safeMovedRequestProperties($properties),
    ))->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.1');

    expect($response->json('errors')['properties.0.repeater.fields.1'][0])->toContain('הערה תלויה')
        ->and($form->fresh()->properties)->toBe($properties);
});

it('checks persisted paused integrations even if the client claims there are none', function () {
    $form = $this->moveForm;
    $form->integrations()->create([
        'integration_id' => 'email',
        'status' => 'paused',
        'data' => ['subject' => 'סכום: {move_source}'],
    ]);
    $properties = $form->properties;
    $payload = safeMoveRequestPayload($form, safeMovedRequestProperties($properties));
    $payload['integrations'] = [];

    $response = $this->putJson(route('open.forms.update', $form), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.1');

    expect($response->json('errors')['properties.0.repeater.fields.1'][0])->toContain('דוא״ל')
        ->and($form->fresh()->properties)->toBe($properties);
});

it('allows moving an exported Sheets field without changing historical column ownership', function (string $integrationType) {
    $form = $this->moveForm;
    $integration = FormIntegration::withoutEvents(fn () => $form->integrations()->create([
        'integration_id' => $integrationType,
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => [
            'repeater_field_id' => 'move_items',
            'columns' => [['id' => 'move_source'], ['id' => 'retired', 'retired_id' => 'move_source']],
            'column_ownership' => ['move_source' => ['field_id' => 'move_source']],
        ],
    ]));
    $storedData = $integration->getRawOriginal('data');

    $this->putJson(route('open.forms.update', $form), safeMoveRequestPayload(
        $form,
        safeMovedRequestProperties($form->properties),
    ))->assertSuccessful();

    expect(array_column($form->fresh()->properties, 'id'))->toBe(['move_items'])
        ->and(array_column($form->fresh()->properties[0]['repeater']['fields'], 'id'))
        ->toBe(['move_existing', 'move_source'])
        ->and($integration->fresh()->getRawOriginal('data'))->toBe($storedData)
        ->and($integration->fresh()->getRawOriginal('integration_id'))->toBe($integrationType);
})->with(['google_sheets', 'google_sheets_v2']);

it('uses persisted Sheets delivery conditions even when the client omits them', function (string $integrationType) {
    $form = $this->moveForm;
    $integration = FormIntegration::withoutEvents(fn () => $form->integrations()->create([
        'integration_id' => $integrationType,
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => ['repeater_field_id' => 'move_items', 'columns' => [['id' => 'move_source']]],
        'logic' => ['operatorIdentifier' => 'and', 'children' => [['value' => [
            'property_meta' => ['id' => 'move_source', 'type' => 'number'],
            'operator' => 'equals',
            'value' => 17,
        ]]]],
    ]));
    $storedLogic = $integration->getRawOriginal('logic');
    $properties = $form->properties;
    $payload = safeMoveRequestPayload($form, safeMovedRequestProperties($properties));
    $payload['integrations'] = [];

    $response = $this->putJson(route('open.forms.update', $form), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.1');

    expect($response->json('errors')['properties.0.repeater.fields.1'][0])->toContain('Google Sheets')
        ->and($form->fresh()->properties)->toBe($properties)
        ->and($integration->fresh()->getRawOriginal('logic'))->toBe($storedLogic);
})->with(['google_sheets', 'google_sheets_v2']);

it('archives the former top-level definition without recasting historical item answers', function () {
    $form = $this->moveForm;
    $job = new StoreFormSubmissionJob($form, [
        'move_source' => 17,
        'move_items' => [
            ['move_existing' => 'פריט היסטורי ראשון'],
            ['move_existing' => 'פריט היסטורי שני'],
        ],
    ]);
    $job->handle();
    $submission = $form->submissions()->findOrFail($job->submissionId);
    $answers = $submission->data;
    $metadata = $submission->meta;

    $this->putJson(route('open.forms.update', $form), safeMoveRequestPayload(
        $form,
        safeMovedRequestProperties($form->properties),
    ))->assertSuccessful();

    $saved = $form->fresh();
    expect(array_column($saved->properties, 'id'))->toBe(['move_items'])
        ->and(array_column($saved->properties[0]['repeater']['fields'], 'id'))->toBe(['move_existing', 'move_source'])
        ->and(collect($saved->removed_properties)->firstWhere('id', 'move_source'))->toMatchArray([
            'name' => 'סכום להעברה', 'type' => 'number',
        ])
        ->and($submission->fresh()->data)->toBe($answers)
        ->and($submission->fresh()->meta)->toBe($metadata);
    foreach ($submission->fresh()->data['move_items'] as $item) {
        expect($item)->not->toHaveKey('move_source');
    }
});

it('accepts redo after a persisted undo archived the moved child', function () {
    $form = $this->moveForm;
    $before = $form->properties;
    $after = safeMovedRequestProperties($before);

    foreach ([$after, $before, $after] as $properties) {
        $form = $form->fresh();
        $this->putJson(route('open.forms.update', $form), safeMoveRequestPayload($form, $properties))
            ->assertSuccessful();
    }

    $saved = $form->fresh();
    expect(array_column($saved->properties, 'id'))->toBe(['move_items'])
        ->and(array_column($saved->properties[0]['repeater']['fields'], 'id'))->toBe(['move_existing', 'move_source']);
});
