<?php

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use App\Service\Forms\FormDefinitionOperations;

function revisionPayload(Form $form, array $changes = []): array
{
    return array_replace($form->toArray(), [
        'expected_revision' => $form->definition_revision,
        'repeater_contract_version' => \App\Service\Forms\RepeaterSchema::CONTRACT_VERSION,
    ], $changes);
}

beforeEach(function () {
    $this->revisionUser = $this->actingAsProUser();
    $this->revisionWorkspace = $this->createUserWorkspace($this->revisionUser);
    $this->revisionForm = $this->createForm($this->revisionUser, $this->revisionWorkspace, [
        'visibility' => 'draft',
        'title' => 'Original',
    ]);
});

it('exposes an initial persistent revision and strong ETag to an authorized editor', function () {
    $this->getJson(route('open.forms.show', $this->revisionForm))
        ->assertOk()
        ->assertJsonPath('definition_revision', 1)
        ->assertHeader('ETag', $this->revisionForm->definitionEtag());
});

it('requires an explicit replacement precondition without mutation', function () {
    $this->putJson(route('open.forms.update', $this->revisionForm), $this->revisionForm->toArray())
        ->assertStatus(428)->assertJsonPath('code', 'form_revision_required');
    expect($this->revisionForm->fresh()->definition_revision)->toBe(1);
    expect($this->revisionForm->versions()->count())->toBe(0);
});

it('rejects malformed or ambiguous preconditions', function ($body, $header) {
    $data = revisionPayload($this->revisionForm);
    $data['expected_revision'] = $body;
    $headers = $header === null ? [] : ['If-Match' => str_replace('{id}', (string) $this->revisionForm->id, $header)];
    $this->putJson(route('open.forms.update', $this->revisionForm), $data, $headers)
        ->assertStatus(422)->assertJsonPath('code', 'form_revision_invalid');
    expect($this->revisionForm->versions()->count())->toBe(0);
})->with([
    [null, null], [0, null], [-1, null], [true, null], [1.5, null], ['01', null], [[], null],
    ['9007199254740992', null], [1, '"form-999999999-v1"'],
    [null, '*'], [null, 'W/"form-{id}-v1"'], [null, '"form-{id}-v1", "form-{id}-v2"'],
    [2, '"form-{id}-v1"'],
]);

it('checks REST and shared-service writers against the same locked revision', function () {
    $original = revisionPayload($this->revisionForm, ['title' => 'Browser edit']);
    $this->putJson(route('open.forms.update', $this->revisionForm), $original)
        ->assertOk()->assertJsonPath('form.definition_revision', 2)->assertJsonPath('status', 'updated');
    $this->putJson(route('open.forms.update', $this->revisionForm), [...$original, 'title' => 'Stale tab'])
        ->assertStatus(412)->assertJsonPath('code', 'form_revision_conflict')
        ->assertJsonPath('definition_revision', 2);

    expect(fn () => app(FormDefinitionOperations::class)->replace(
        $this->revisionUser,
        $this->revisionForm,
        1,
        [...$original, 'title' => 'Stale service'],
    ))->toThrow(FormRevisionException::class);
    expect($this->revisionForm->fresh()->title)->toBe('Browser edit');
    expect($this->revisionForm->versions()->count())->toBe(1);
});

it('answers a save resent after its response was lost as unchanged, without a second revision', function () {
    $sent = revisionPayload($this->revisionForm, ['title' => 'Saved once']);
    $this->putJson(route('open.forms.update', $this->revisionForm), $sent)
        ->assertOk()->assertJsonPath('form.definition_revision', 2);
    $landed = $this->revisionForm->fresh();
    $versions = $landed->versions()->count();

    $this->putJson(route('open.forms.update', $this->revisionForm), $sent)
        ->assertOk()
        ->assertJsonPath('status', 'no_op')
        ->assertJsonPath('definition_revision', 2)
        ->assertJsonPath('form.title', 'Saved once')
        ->assertHeader('ETag', $landed->definitionEtag());
    expect($landed->fresh()->updated_at->equalTo($landed->updated_at))->toBeTrue()
        ->and($landed->versions()->count())->toBe($versions);
});

it('recognises a resent field edit after the server normalized and archived it', function () {
    $properties = $this->revisionForm->properties;
    $sent = revisionPayload($this->revisionForm, ['properties' => [
        ...array_slice($properties, 1),
        [...$properties[0], 'id' => (string) \Illuminate\Support\Str::uuid(), 'name' => 'Added'],
    ]]);
    $etag = ['If-Match' => $this->revisionForm->definitionEtag()];
    $this->putJson(route('open.forms.update', $this->revisionForm), $sent, $etag)->assertOk();
    $landed = $this->revisionForm->fresh();
    expect($landed->definition_revision)->toBe(2)
        ->and(array_column($landed->removed_properties ?? [], 'id'))->toContain($properties[0]['id']);

    $this->putJson(route('open.forms.update', $this->revisionForm), $sent, $etag)
        ->assertOk()->assertJsonPath('status', 'no_op')->assertJsonPath('definition_revision', 2);
    expect($landed->fresh()->getAttributes())->toBe($landed->getAttributes());
});

it('keeps the 412 for a resent save once someone else changed the form', function () {
    $sent = revisionPayload($this->revisionForm, ['title' => 'Mine']);
    $this->putJson(route('open.forms.update', $this->revisionForm), $sent)->assertOk();
    $this->putJson(route('open.forms.update', $this->revisionForm), revisionPayload($this->revisionForm->fresh(), [
        'title' => 'Theirs',
    ]))->assertOk()->assertJsonPath('definition_revision', 3);

    $this->putJson(route('open.forms.update', $this->revisionForm), $sent)
        ->assertStatus(412)->assertJsonPath('code', 'form_revision_conflict')
        ->assertJsonPath('definition_revision', 3);
    expect($this->revisionForm->fresh()->title)->toBe('Theirs')
        ->and($this->revisionForm->versions()->count())->toBe(2);
});

it('answers a stale or future write that cannot be a replay with the 412', function () {
    $operations = app(FormDefinitionOperations::class);
    $current = revisionPayload($this->revisionForm);
    $operations->replace($this->revisionUser, $this->revisionForm, 1, [...$current, 'title' => 'Newer']);

    // Validated against the newer form, not reported as the author's mistake.
    expect(fn () => $operations->replace($this->revisionUser, $this->revisionForm, 1, [
        ...$current, 'title' => 'Newer', 'visibility' => 'nowhere',
    ]))->toThrow(fn (FormRevisionException $e) => expect($e->errorCode)->toBe('form_revision_conflict'));
    // Content that matches is still no replay from a revision the form never had.
    expect(fn () => $operations->replace($this->revisionUser, $this->revisionForm, 5, [
        ...$current, 'title' => 'Newer',
    ]))->toThrow(fn (FormRevisionException $e) => expect($e->errorCode)->toBe('form_revision_conflict'));
    expect($this->revisionForm->fresh()->definition_revision)->toBe(2)
        ->and($this->revisionForm->versions()->count())->toBe(1);
});

it('accepts If-Match alone and leaves a canonical no-op revision and history unchanged', function () {
    $first = $this->putJson(route('open.forms.update', $this->revisionForm), revisionPayload($this->revisionForm))
        ->assertOk();
    $canonical = $first->json('form');
    unset($canonical['expected_revision']);
    $before = $this->revisionForm->fresh();
    $versions = $before->versions()->count();
    $probe = clone $before;
    $probe->fill(app(FormDefinitionOperations::class)->prepare($this->revisionUser, $before, $canonical)['data']);
    expect($probe->definitionIsDirty())->toBeFalse();
    $this->putJson(route('open.forms.update', $before), $canonical, ['If-Match' => $before->definitionEtag()])
        ->assertOk()->assertJsonPath('status', 'no_op')
        ->assertJsonPath('form.definition_revision', $before->definition_revision);
    expect($before->fresh()->updated_at->equalTo($before->updated_at))->toBeTrue();
    expect($before->versions()->count())->toBe($versions);
});

it('does not disclose another tenant revision before authorization', function () {
    $outsider = $this->createUser();
    $workspace = $this->createUserWorkspace($outsider);
    $other = $this->createForm($outsider, $workspace);
    $response = $this->putJson(route('open.forms.update', $other), revisionPayload($other));
    $response->assertForbidden()->assertJsonMissingPath('definition_revision')->assertHeaderMissing('ETag');
});

it('rolls back invalid definitions without snapshots or partial writes', function () {
    $this->putJson(route('open.forms.update', $this->revisionForm), revisionPayload($this->revisionForm, [
        'title' => 'Must not persist',
        'properties' => [['id' => 'bad', 'type' => 'unknown', 'name' => 'Bad']],
    ]))->assertUnprocessable();
    expect($this->revisionForm->fresh()->title)->toBe('Original');
    expect($this->revisionForm->fresh()->definition_revision)->toBe(1);
    expect($this->revisionForm->versions()->count())->toBe(0);
});

it('fences quiet model writers and rejects unversioned query-builder definitions', function () {
    $stale = $this->revisionForm->fresh();
    $this->revisionForm->update(['title' => 'First']);
    $stale->title = 'Lost update';
    expect(fn () => $stale->saveQuietly())->toThrow(FormRevisionException::class);
    expect(fn () => Form::whereKey($stale->id)->update(['title' => 'Bypass']))->toThrow(LogicException::class);
    expect($stale->fresh()->title)->toBe('First');
    expect($stale->fresh()->definition_revision)->toBe(2);
});

it('does not invalidate definitions for counters or dashboard organization', function () {
    $this->revisionForm->update(['pinned_at' => now()]);
    Form::whereKey($this->revisionForm->id)->update(['auto_increment_sequence' => 5]);
    expect($this->revisionForm->fresh()->definition_revision)->toBe(1);
});

it('rejects exhausted revisions without retaining a snapshot or mutation', function () {
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $this->revisionForm->id)
        ->update(['definition_revision' => \App\Service\Forms\FormRevision::MAX]);
    $this->revisionForm->refresh();

    $this->putJson(route('open.forms.update', $this->revisionForm), revisionPayload($this->revisionForm, [
        'title' => 'Must not overflow',
    ]))->assertStatus(409)->assertJsonPath('code', 'form_revision_exhausted');

    expect($this->revisionForm->fresh()->title)->toBe('Original')
        ->and($this->revisionForm->fresh()->definition_revision)->toBe(\App\Service\Forms\FormRevision::MAX)
        ->and($this->revisionForm->versions()->count())->toBe(0);
});

it('rejects every unfenced definition builder mutation', function (string $method, array $arguments) {
    $before = $this->revisionForm->fresh()->getAttributes();
    expect(fn () => Form::whereKey($this->revisionForm->id)->{$method}(...$arguments))
        ->toThrow(LogicException::class);
    expect($this->revisionForm->fresh()->getAttributes())->toBe($before);
})->with([
    ['update', [['forms.title' => 'Bypass']]],
    ['update', [['settings->form_direction' => 'rtl']]],
    ['increment', ['definition_revision']],
    ['increment', ['auto_increment_sequence', 1, ['title' => 'Bypass']]],
    ['decrement', ['definition_revision']],
    ['incrementEach', [['definition_revision' => 1]]],
    ['decrementEach', [['definition_revision' => 1]]],
    ['upsert', [[['id' => 1, 'title' => 'Bypass']], ['id'], ['title']]],
    ['delete', []],
    ['forceDelete', []],
]);

it('does not fabricate revision metadata for an unsaved owner preview', function () {
    $preview = $this->makeForm($this->revisionUser, $this->revisionWorkspace);
    $response = (new \App\Http\Resources\FormResource($preview))->response();
    expect($response->headers->has('ETag'))->toBeFalse()
        ->and($response->getData(true))->not->toHaveKeys(['definition_revision', 'etag']);
});

it('does not increment the parent or rewrite a PDF layout for equivalent JSON key order', function () {
    $templates = app(\App\Service\Forms\FormPdfTemplateOperations::class);
    $fieldId = $this->revisionForm->properties[0]['id'];
    $saved = $templates->save($this->revisionUser, $this->revisionForm, 1, [
        'name' => 'Layout',
        'zones' => [['field_id' => $fieldId, 'page' => 1, 'x' => 10, 'y' => 20]],
    ]);
    $before = $this->revisionForm->pdfTemplates()->firstOrFail()->getAttributes();
    $noop = $templates->save($this->revisionUser, $this->revisionForm, $saved['definition_revision'], [
        'name' => 'Layout',
        'zones' => [['y' => 20, 'x' => 10, 'page' => 1, 'field_id' => $fieldId]],
    ], $saved['id']);

    expect($noop['status'])->toBe('no_op')
        ->and($noop['definition_revision'])->toBe($saved['definition_revision'])
        ->and($this->revisionForm->pdfTemplates()->firstOrFail()->getAttributes())->toBe($before);
});
