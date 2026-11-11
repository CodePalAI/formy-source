<?php

use App\Events\Forms\FormSaved;
use App\Exceptions\FormRevisionException;
use App\Models\Forms\FormVersion;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormDraftChangeService;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Validation\ValidationException;

beforeEach(function () {
    $this->user = $this->actingAsProUser();
    $this->workspace = $this->createUserWorkspace($this->user);
    $this->form = $this->createForm($this->user, $this->workspace, [
        'title' => 'Draft', 'visibility' => 'draft',
        'properties' => [
            ['id' => 'quantity', 'name' => 'Quantity', 'type' => 'number'],
            ['id' => 'description', 'name' => 'Description', 'type' => 'text'],
        ],
    ]);
    $this->changes = app(FormDraftChangeService::class);
});

it('previews deterministic generated IDs and persists the same whole batch once', function () {
    $batch = ['operations' => [
        ['action' => 'add', 'client_id' => 'price', 'block' => ['type' => 'number', 'name' => 'Price']],
        ['action' => 'add', 'client_id' => 'total', 'block' => ['type' => 'computed', 'name' => 'Total', 'formula' => '{quantity} * {$price}']],
        ['action' => 'move', 'id' => '$price', 'before_id' => 'quantity'],
    ], 'title' => 'Invoice'];
    $before = $this->form->fresh()->getAttributes();
    $first = $this->changes->preview($this->user, $this->form, 1, $batch);
    $second = $this->changes->preview($this->user, $this->form, 1, $batch);
    expect($first['status'])->toBe('would_update')
        ->and($first['generated_ids'])->toBe($second['generated_ids'])
        ->and($this->form->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe(0);
    $saved = $this->changes->apply($this->user, $this->form, 1, $batch);
    expect($saved['status'])->toBe('updated')
        ->and($saved['definition_revision'])->toBe(2)
        ->and($saved['generated_ids'])->toBe($first['generated_ids'])
        ->and($saved['form']->properties)->toBe($first['form']->properties)
        ->and($saved['form']->properties[0]['id'])->toBe($first['generated_ids']['price'])
        ->and(FormVersion::count())->toBe(1);
    expect(fn () => $this->changes->apply($this->user, $this->form, 1, $batch))->toThrow(FormRevisionException::class);
});

it('supports explicit stable IDs and before-null append without replacing old identities', function () {
    $saved = $this->changes->apply($this->user, $this->form, 1, ['operations' => [
        ['action' => 'add', 'before_id' => null, 'block' => ['id' => 'email', 'type' => 'email', 'name' => 'Email']],
        ['action' => 'move', 'id' => 'quantity', 'before_id' => null],
    ]]);
    expect(array_column($saved['form']->properties, 'id'))->toBe(['description', 'email', 'quantity']);
});

it('rejects the entire batch when any field, formula, identity or anchor is invalid', function ($operation) {
    $before = $this->form->fresh()->getAttributes();
    expect(fn () => $this->changes->apply($this->user, $this->form, 1, ['title' => 'Do not save', 'operations' => [
        ['action' => 'update', 'id' => 'description', 'block' => ['name' => 'Changed']],
        $operation,
    ]]))->toThrow(ValidationException::class);
    expect($this->form->fresh()->getAttributes())->toBe($before)->and(FormVersion::count())->toBe(0);
})->with([
    [['action' => 'move', 'id' => 'quantity', 'after_id' => 'missing']],
    [['action' => 'add', 'block' => ['id' => 'quantity', 'name' => 'Duplicate', 'type' => 'number']]],
    [['action' => 'update', 'id' => 'description', 'block' => ['id' => 'changed-id']]],
    [['action' => 'add', 'block' => ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{missing} + 1']]],
    [['action' => 'add', 'block' => ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => 'SUM({quantity})']]],
    [['action' => 'add', 'block' => ['id' => 'unsupported', 'name' => 'Bad', 'type' => 'unknown']]],
    [['action' => 'move', 'id' => 'quantity', 'before_id' => []]],
    [['action' => 'duplicate', 'id' => 'quantity', 'client_id' => 'copy', 'block' => 'invalid']],
    [['action' => 'delete', 'id' => 'quantity', 'block' => ['name' => 'Ignored']]],
    [['action' => 'update', 'id' => 'quantity', 'block' => ['name' => 'Name'], 'after_id' => 'description']],
    [['action' => 'clear_logic', 'id' => 'quantity', 'client_id' => 'unused']],
]);

it('rejects live targets and publication, privacy or notification smuggling in draft batches', function ($batch) {
    expect(fn () => $this->changes->apply($this->user, $this->form, 1, $batch))->toThrow(ValidationException::class);
    expect($this->form->fresh()->definition_revision)->toBe(1)->and(FormVersion::count())->toBe(0);
})->with([
    [['visibility' => 'public']],
    [['notification_operations' => [['action' => 'enable_notification']]]],
    [['settings_operations' => [['action' => 'set_privacy', 'enable_ip_tracking' => true]]]],
    [['settings_operations' => [['action' => 'set_experience', 'use_captcha' => false]]]],
]);

it('requires a real authorized draft and never downgrades live forms to evade approval', function () {
    $this->form->update(['visibility' => 'public']);
    expect(fn () => $this->changes->preview($this->user, $this->form, 2, ['title' => 'No']))->toThrow(FormRevisionException::class);
    $other = $this->createUser();
    expect(fn () => $this->changes->apply($other, $this->form, 2, []))->toThrow(\Illuminate\Auth\Access\AuthorizationException::class);
    expect($this->form->fresh()->visibility)->toBe('public')->and($this->form->fresh()->definition_revision)->toBe(2);
});

it('does not dispatch events, providers, jobs, integrations or saved state during preview', function () {
    \Illuminate\Support\Facades\Cache::flush();
    Event::fake([
        FormSaved::class,
        \App\Events\Models\FormCreated::class,
        \App\Events\Models\FormIntegrationCreated::class,
        \App\Events\Models\FormIntegrationSaved::class,
        'eloquent.saving: ' . FormVersion::class,
        \Illuminate\Cache\Events\KeyWritten::class,
        \Illuminate\Cache\Events\KeyForgotten::class,
    ]);
    Queue::fake();
    Http::preventStrayRequests();
    $integrationCount = FormIntegration::withTrashed()->count();
    $before = $this->form->fresh()->getAttributes();
    $this->changes->preview($this->user, $this->form, 1, ['operations' => [
        ['action' => 'delete', 'id' => 'description'],
    ]]);
    Event::assertNothingDispatched();
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    expect($this->form->fresh()->getAttributes())->toBe($before)
        ->and(FormIntegration::withTrashed()->count())->toBe($integrationCount)
        ->and(FormVersion::count())->toBe(0);
});

it('keeps no-op history, timestamps and form-save effects unchanged', function () {
    $canonical = app(FormDefinitionOperations::class)->replace($this->user, $this->form, 1, app(FormDefinitionOperations::class)->editableData($this->form));
    $before = $this->form->fresh();
    $versions = FormVersion::count();
    Event::fake([FormSaved::class]);
    $saved = $this->changes->apply($this->user, $before, $canonical['definition_revision'], [
        'operations' => [['action' => 'update', 'id' => 'description', 'block' => ['name' => 'Description']]],
    ]);
    expect($saved['status'])->toBe('no_op')
        ->and($before->fresh()->definition_revision)->toBe($canonical['definition_revision'])
        ->and($before->fresh()->updated_at->equalTo($before->updated_at))->toBeTrue()
        ->and(FormVersion::count())->toBe($versions);
    Event::assertNotDispatched(FormSaved::class);
});

it('archives deleted fields and preserves option settings and repeater children', function () {
    config(['formy.repeatable_groups.enabled' => true]);
    $this->form->update(['properties' => [
        ['id' => 'choices', 'name' => 'Choice', 'type' => 'select', 'select' => ['options' => [
            ['id' => 'Option 1', 'name' => 'One', 'score' => 3],
            ['id' => 'Option 2', 'name' => 'Two', 'score' => 5],
        ]]],
        ['id' => 'rows', 'name' => 'Rows', 'type' => 'repeater', 'repeater' => ['fields' => [
            ['id' => 'item', 'name' => 'Item', 'type' => 'text'],
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
        ]]],
    ]]);
    $saved = $this->changes->apply($this->user, $this->form, 2, ['operations' => [
        ['action' => 'update', 'id' => 'choices', 'block' => ['name' => 'Renamed']],
        ['action' => 'delete', 'parent_id' => 'rows', 'id' => 'item'],
    ]]);
    expect($saved['form']->properties[0]['select']['options'][0])->toBe(['id' => 'Option 1', 'name' => 'One', 'score' => 3])
        ->and($saved['form']->properties[1]['repeater']['removed_fields'][0]['id'])->toBe('item')
        ->and($saved['form']->properties[1]['repeater']['fields'][0]['id'])->toBe('amount');
    $saved = $this->changes->apply($this->user, $this->form, $saved['definition_revision'], ['operations' => [
        ['action' => 'delete', 'id' => 'choices'],
    ]]);
    expect($saved['form']->removed_properties[0]['select']['options'][1]['id'])->toBe('Option 2');
});

it('cannot reuse a deleted identity as a new field within the same atomic batch', function () {
    $before = $this->form->fresh()->getAttributes();
    expect(fn () => $this->changes->apply($this->user, $this->form, 1, ['operations' => [
        ['action' => 'delete', 'id' => 'quantity'],
        ['action' => 'add', 'block' => ['id' => 'quantity', 'type' => 'text', 'name' => 'Unrelated answer']],
    ]]))->toThrow(ValidationException::class);
    expect($this->form->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe(0);
});

it('never recycles an archived child after an earlier parent patch clears its request archive', function (string $operation) {
    config(['formy.repeatable_groups.enabled' => true]);
    $this->form->update(['properties' => [
        ['id' => 'rows', 'name' => 'Rows', 'type' => 'repeater', 'repeater' => ['fields' => [
            ['id' => 'historical', 'name' => 'Historical answer', 'type' => 'text'],
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
        ]]],
    ]]);
    $removed = $this->changes->apply($this->user, $this->form, 2, ['operations' => [
        ['action' => 'delete', 'parent_id' => 'rows', 'id' => 'historical'],
    ]]);
    $before = $this->form->fresh()->getAttributes();
    $versions = FormVersion::count();

    expect(fn () => $this->changes->{$operation}($this->user, $this->form, $removed['definition_revision'], [
        'title' => 'Must not persist',
        'operations' => [
            ['action' => 'update', 'id' => 'rows', 'block' => ['repeater' => ['removed_fields' => []]]],
            ['action' => 'add', 'parent_id' => 'rows', 'block' => ['id' => 'historical', 'name' => 'Unrelated answer', 'type' => 'email']],
        ],
    ]))->toThrow(ValidationException::class);
    expect($this->form->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($versions);
})->with(['preview', 'apply']);

it('projects managed-email PDF changes in preview without persisting notifications or dispatching work', function () {
    $this->form->update(['properties' => [
        ...$this->form->properties,
        ['id' => 'email', 'type' => 'email', 'name' => 'Email'],
    ]]);
    app(\App\Service\Forms\EmailFieldSubmissionCopyService::class)
        ->configure($this->user, $this->form, $this->form->definition_revision, 'email', true);
    $this->form->refresh();
    $base = $this->form->definition_revision;
    $before = $this->form->getAttributes();
    $integration = $this->form->integrations()->firstOrFail();
    $integrationBefore = $integration->getAttributes();
    $batch = ['operations' => [['action' => 'delete', 'id' => 'email']]];
    Event::fake([
        FormSaved::class,
        \App\Events\Models\FormIntegrationCreated::class,
        \App\Events\Models\FormIntegrationSaved::class,
        'eloquent.deleting: ' . FormIntegration::class,
    ]);
    Queue::fake();
    Http::preventStrayRequests();

    $preview = $this->changes->preview($this->user, $this->form, $base, $batch);
    Event::assertNothingDispatched();
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    expect($this->form->fresh()->getAttributes())->toBe($before)
        ->and($integration->fresh()->getAttributes())->toBe($integrationBefore)
        ->and($preview['form']->pdf_settings['enabled'])->toBeFalse();

    $saved = $this->changes->apply($this->user, $this->form, $base, $batch);
    expect($saved['form']->pdf_settings)->toBe($preview['form']->pdf_settings)
        ->and($saved['form']->properties)->toBe($preview['form']->properties)
        ->and($saved['definition_revision'])->toBe($base + 1)
        ->and(FormIntegration::withTrashed()->findOrFail($integration->id)->trashed())->toBeTrue();
});
