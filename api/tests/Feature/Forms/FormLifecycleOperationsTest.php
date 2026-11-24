<?php

use App\Exceptions\FormRevisionException;
use App\Events\Forms\FormSaved;
use App\Models\Forms\Form;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\FormVersionSnapshotter;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;

beforeEach(function () {
    $this->lifecycleActor = $this->actingAsProUser();
    $this->lifecycleWorkspace = $this->createUserWorkspace($this->lifecycleActor);
    $this->lifecycleForm = $this->createForm($this->lifecycleActor, $this->lifecycleWorkspace, [
        'visibility' => 'draft',
    ]);
});

it('trashes through the shared authorized revision boundary without replacing the definition', function () {
    $before = $this->lifecycleForm->getAttributes();
    $saved = app(FormLifecycleOperations::class)->trash($this->lifecycleActor, $this->lifecycleForm, 1);
    $stored = Form::withTrashed()->findOrFail($this->lifecycleForm->id);

    expect($saved['status'])->toBe('updated')
        ->and($saved['definition_revision'])->toBe(2)
        ->and($saved['etag'])->toBe('"form-'.$stored->id.'-v2"')
        ->and($stored->trashed())->toBeTrue()
        ->and($stored->getRawOriginal('properties'))->toBe($before['properties'])
        ->and($stored->workspace_id)->toBe($this->lifecycleWorkspace->id)
        ->and($stored->versions()->count())->toBe(0);
});

it('does not repeat the trash cascade or advance an already-trashed revision', function () {
    $operations = app(FormLifecycleOperations::class);
    $operations->trash($this->lifecycleActor, $this->lifecycleForm, 1);
    $before = $this->lifecycleForm->getAttributes();
    $this->travel(5)->minutes();
    $saved = $operations->trash($this->lifecycleActor, $this->lifecycleForm, 2);

    expect($saved['status'])->toBe('no_op')
        ->and($saved['definition_revision'])->toBe(2)
        ->and($this->lifecycleForm->getAttributes())->toBe($before);
});

it('rejects a stale trash intent even when its target was already trashed', function () {
    $operations = app(FormLifecycleOperations::class);
    $operations->trash($this->lifecycleActor, $this->lifecycleForm, 1);

    expect(fn () => $operations->trash($this->lifecycleActor, $this->lifecycleForm, 1))
        ->toThrow(FormRevisionException::class);
    expect($this->lifecycleForm->getRawOriginal('definition_revision'))->toBe(2);
});

it('reauthorizes native lifecycle calls instead of treating a model as permission', function () {
    $outsider = $this->createUser();

    expect(fn () => app(FormLifecycleOperations::class)->trash($outsider, $this->lifecycleForm, 1))
        ->toThrow(AuthorizationException::class);
    expect($this->lifecycleForm->fresh()->definition_revision)->toBe(1)
        ->and($this->lifecycleForm->fresh()->trashed())->toBeFalse();
});

it('keeps a surrounding operation transaction atomic on a later native conflict', function () {
    $second = $this->createForm($this->lifecycleActor, $this->lifecycleWorkspace, ['visibility' => 'draft']);
    $second->update(['title' => 'Newer native edit']);

    expect(fn () => DB::transaction(function () use ($second) {
        $operations = app(FormLifecycleOperations::class);
        $operations->trash($this->lifecycleActor, $this->lifecycleForm, 1);
        $operations->trash($this->lifecycleActor, $second, 1);
    }))->toThrow(FormRevisionException::class);

    expect($this->lifecycleForm->fresh()->trashed())->toBeFalse()
        ->and($this->lifecycleForm->fresh()->definition_revision)->toBe(1)
        ->and($second->fresh()->trashed())->toBeFalse()
        ->and($second->fresh()->definition_revision)->toBe(2);
});

it('unpublishes only visibility and preserves native definition history and the first publication date', function (string $visibility) {
    $form = $this->lifecycleForm;
    $form->update([
        'visibility' => $visibility,
        'published_at' => now()->subWeek(),
        'removed_properties' => [['id' => 'historical', 'name' => 'Historical answer', 'type' => 'text']],
    ]);
    app(FormVersionSnapshotter::class)->snapshot($form, $this->lifecycleActor->id);
    $versions = $form->versions()->get()->toArray();
    $form->refresh();
    $before = $form->getAttributes();
    Event::fake([FormSaved::class]);
    $this->travel(5)->minutes();

    $saved = app(FormLifecycleOperations::class)->unpublish($this->lifecycleActor, $form, $form->definition_revision);
    $changed = $visibility !== 'draft';
    $after = $form->fresh()->getAttributes();
    expect($saved['status'])->toBe($changed ? 'updated' : 'no_op')
        ->and($saved['definition_revision'])->toBe($before['definition_revision'] + (int) $changed)
        ->and($saved['etag'])->toBe($form->fresh()->definitionEtag())
        ->and($after['visibility'])->toBe('draft')
        ->and(Arr::except($after, ['visibility', 'updated_at', 'definition_revision']))
        ->toBe(Arr::except($before, ['visibility', 'updated_at', 'definition_revision']))
        ->and($form->versions()->get()->toArray())->toBe($versions);
    Event::assertDispatchedTimes(FormSaved::class, (int) $changed);
    if (! $changed) {
        expect($after)->toBe($before);
    }
})->with(['public', 'closed', 'draft']);

it('does not turn stale or unauthorized unpublish requests into no-ops', function () {
    $operations = app(FormLifecycleOperations::class);
    $this->lifecycleForm->update(['visibility' => 'public']);
    $revision = $this->lifecycleForm->definition_revision;
    $outsider = $this->createUser();
    expect(fn () => $operations->unpublish($outsider, $this->lifecycleForm, $revision - 1))
        ->toThrow(AuthorizationException::class);
    $operations->unpublish($this->lifecycleActor, $this->lifecycleForm, $revision);
    expect(fn () => $operations->unpublish($this->lifecycleActor, $this->lifecycleForm, $revision))
        ->toThrow(FormRevisionException::class);
    expect($this->lifecycleForm->fresh()->definition_revision)->toBe($revision + 1);
});

it('does not report an update when a native saving listener cancels persistence', function () {
    $form = $this->lifecycleForm;
    $form->update(['visibility' => 'public']);
    $before = $form->fresh()->getAttributes();
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::saving(fn (Form $candidate) => $candidate->id === $form->id ? false : null);
        expect(fn () => app(FormLifecycleOperations::class)->unpublish(
            $this->lifecycleActor,
            $form,
            $form->definition_revision,
        ))->toThrow(RuntimeException::class);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    expect($form->fresh()->getAttributes())->toBe($before);
});

it('does not revive a trashed form through the narrow unpublish boundary', function () {
    $this->lifecycleForm->delete();
    $before = Form::withTrashed()->findOrFail($this->lifecycleForm->id)->getAttributes();
    try {
        app(FormLifecycleOperations::class)->unpublish(
            $this->lifecycleActor,
            $this->lifecycleForm,
            $this->lifecycleForm->definition_revision,
        );
        $this->fail('A deleted form cannot be an unpublish target.');
    } catch (\Symfony\Component\HttpKernel\Exception\HttpException $exception) {
        expect($exception->getStatusCode())->toBe(404);
    }
    expect(Form::withTrashed()->findOrFail($this->lifecycleForm->id)->getAttributes())->toBe($before);
});

it('rolls back the complete explicit unpublish batch when a later frozen target conflicts', function () {
    $first = $this->lifecycleForm;
    $first->update(['visibility' => 'public']);
    $second = $this->createForm($this->lifecycleActor, $this->lifecycleWorkspace, ['visibility' => 'public']);
    $before = $first->fresh()->getAttributes();
    $second->update(['title' => 'Newer native edit']);
    expect(fn () => DB::transaction(function () use ($first, $second) {
        $operations = app(FormLifecycleOperations::class);
        $operations->unpublish($this->lifecycleActor, $first, $first->definition_revision);
        $operations->unpublish($this->lifecycleActor, $second, 1);
    }))->toThrow(FormRevisionException::class);
    expect($first->fresh()->getAttributes())->toBe($before)
        ->and($second->fresh()->visibility)->toBe('public');
});
