<?php

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\SubmissionFileObject;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileLocalStore;
use App\Service\Forms\Submissions\Files\SubmissionFilePrincipalKind;
use App\Service\Forms\Submissions\Files\SubmissionFileSourceKind;
use App\Service\Forms\Submissions\Files\SubmissionFileState;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

function managedMoveInventory(
    Form $form,
    SubmissionFileState $state = SubmissionFileState::Adopted,
    ?int $originWorkspaceId = null,
): SubmissionFileObject {
    $id = (string) Str::uuid();
    $generation = (string) Str::uuid();
    $workspaceId = $originWorkspaceId ?? $form->workspace_id;
    $charge = match ($state) {
        SubmissionFileState::Adopted => 'committed',
        SubmissionFileState::Erased => 'released',
        default => 'pending',
    };
    $object = SubmissionFileObject::forceCreate([
        'id' => $id, 'generation' => $generation, 'backend_binding' => hash('sha256', 'move-guard-fixture'),
        'workspace_id' => $workspaceId, 'form_id' => $form->id, 'field_id' => 'upload',
        'principal_kind' => SubmissionFilePrincipalKind::OwnerUpdate, 'actor_id' => $form->creator_id,
        'form_revision' => $form->definition_revision, 'submission_id' => $form->submissions()->sole()->id,
        'submission_revision' => 1, 'intent_binding' => hash('sha256', $id),
        'source_kind' => SubmissionFileSourceKind::Upload, 'disk' => SubmissionFileConfiguration::DISK,
        'path' => SubmissionFileLocalStore::key($id, $generation), 'reference' => 'native-file:'.$id.':'.$generation,
        'state' => $state, 'charge' => $charge, 'reserved_bytes' => 1024, 'bytes' => 5,
        'digest' => hash('sha256', 'hello'), 'name' => 'proof.txt', 'mime_type' => 'text/plain',
        'adopted_submission_id' => $charge === 'committed' ? $form->submissions()->sole()->id : null,
        'expires_at' => now()->subDay(), 'cleanup_seconds' => 120,
        'erased_at' => $state === SubmissionFileState::Erased ? now() : null,
    ]);
    DB::table('submission_file_budgets')->insert([
        'workspace_id' => $workspaceId, 'pending_objects' => $charge === 'pending' ? 1 : 0,
        'pending_bytes' => $charge === 'pending' ? 1024 : 0,
        'committed_bytes' => $charge === 'committed' ? 5 : 0,
    ]);
    DB::table('submission_file_capacity')->where('id', 1)->update([
        'backend_binding' => $object->backend_binding, 'pending_objects' => $charge === 'pending' ? 1 : 0,
        'pending_bytes' => $charge === 'pending' ? 1024 : 0,
    ]);

    return $object;
}

function managedMoveSnapshot(Form $form): array
{
    $tables = [
        'workspaces' => 'id', 'submission_file_objects' => 'id', 'submission_file_capacity' => 'id',
        'submission_file_budgets' => 'workspace_id', 'form_submission_files' => 'id',
        'form_submission_file_deletions' => 'id', 'jobs' => 'id',
    ];
    $state = [
        'form' => $form->fresh()->getAttributes(),
        'rows' => $form->submissions()->orderBy('id')->get()->map->getAttributes()->all(),
        'versions' => $form->versions()->orderBy('id')->get()->map->getAttributes()->all(),
        'audits' => AdminAuditLog::orderBy('id')->get()->map->getAttributes()->all(),
    ];
    foreach ($tables as $table => $key) {
        $state[$table] = DB::table($table)->orderBy($key)->get()->map(fn ($row) => (array) $row)->all();
    }

    return $state;
}

beforeEach(function () {
    Queue::fake();
    Mail::fake();
    Http::preventStrayRequests();
    config([
        'app.self_hosted' => false, 'formy.pricing_enabled' => true,
        'opnform.extra_pro_users_emails' => [], 'submission-files.enabled' => false,
        'submission-files.backend' => 'unavailable', 'submission-files.root' => null,
        'submission-files.limits' => [], 'native-entitlements.authority_generation' => 0,
    ]);
    $this->moveActor = $this->actingAsUser();
    $this->moveOrigin = $this->createUserWorkspace($this->moveActor);
    $this->moveDestination = $this->createUserWorkspace($this->moveActor);
    $this->moveForm = $this->createForm($this->moveActor, $this->moveOrigin, [
        'title' => 'Original', 'visibility' => 'draft', 'no_branding' => true, 'enable_ip_tracking' => true,
        'properties' => [['id' => 'upload', 'type' => 'files', 'name' => 'Upload']],
    ])->fresh();
    $this->moveForm->submissions()->create(['data' => ['answer' => 'Retained'], 'status' => 'completed']);
    Queue::fake();
    Mail::fake();
});

it('refuses managed inventory moves regardless of state or disabled admission without partial effects', function (SubmissionFileState $state) {
    managedMoveInventory($this->moveForm, $state);
    $before = managedMoveSnapshot($this->moveForm);
    $etag = $this->moveForm->definitionEtag();
    $events = 0;
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    Storage::shouldReceive('disk')->never();
    try {
        Form::saving(function () use (&$events): void {
            $events++;
        });
        $this->postJson(route('open.forms.workspace.update', [$this->moveForm, $this->moveDestination]), [], [
            'If-Match' => $this->moveForm->definitionEtag(),
        ])->assertUnprocessable()
            ->assertJsonValidationErrors('workspace_id')
            ->assertJsonPath('errors.workspace_id.0', trans('messages.form.workspace_move_managed_files'));
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    expect(managedMoveSnapshot($this->moveForm))->toBe($before)->and($events)->toBe(0)
        ->and($this->moveForm->fresh()->definitionEtag())->toBe($etag);
    Queue::assertNothingPushed();
    Mail::assertNothingOutgoing();
    Http::assertNothingSent();
})->with(SubmissionFileState::cases());

it('fences direct quiet and shared definition moves at the same persistence boundary', function (string $writer) {
    managedMoveInventory($this->moveForm);
    $before = managedMoveSnapshot($this->moveForm);
    $move = function (Form $form) use ($writer): void {
        $form->forceFill(['workspace_id' => $this->moveDestination->id, 'title' => 'Must not persist']);
        $writer === 'quiet' ? $form->saveQuietly() : $form->save();
    };
    $call = $writer === 'shared'
        ? fn () => app(FormDefinitionOperations::class)->locked(
            $this->moveActor,
            $this->moveForm,
            $this->moveForm->definition_revision,
            $move,
            additionalWorkspaceIds: [$this->moveDestination->id],
        )
        : fn () => $move($this->moveForm);
    expect($call)->toThrow(ValidationException::class)
        ->and(managedMoveSnapshot($this->moveForm))->toBe($before);
})->with(['model', 'quiet', 'shared']);

it('does not ignore retained inventory whose immutable origin differs from the current workspace', function () {
    $historicalOrigin = $this->createUserWorkspace($this->moveActor);
    managedMoveInventory($this->moveForm, SubmissionFileState::Erased, $historicalOrigin->id);
    $before = managedMoveSnapshot($this->moveForm);
    $this->moveForm->workspace_id = $this->moveDestination->id;
    expect(fn () => $this->moveForm->saveQuietly())->toThrow(ValidationException::class)
        ->and(managedMoveSnapshot($this->moveForm))->toBe($before);
});

it('uses the existing English and Hebrew validation messages for a refused move', function (string $locale) {
    managedMoveInventory($this->moveForm);
    app()->setLocale($locale);
    $message = trans('messages.form.workspace_move_managed_files');
    expect($message)->not->toBe('messages.form.workspace_move_managed_files');
    $this->moveForm->workspace_id = $this->moveDestination->id;
    try {
        $this->moveForm->saveQuietly();
        $this->fail('A managed inventory move must not persist.');
    } catch (ValidationException $exception) {
        expect($exception->errors())->toBe(['workspace_id' => [$message]]);
    }
})->with(['en', 'he']);

it('keeps a same-workspace no-op and ordinary definition updates independent of managed inventory', function () {
    managedMoveInventory($this->moveForm, SubmissionFileState::Erased);
    $before = managedMoveSnapshot($this->moveForm);
    $inventoryQueries = [];
    DB::listen(function ($query) use (&$inventoryQueries): void {
        if (str_contains($query->sql, 'submission_file_objects')) {
            $inventoryQueries[] = $query->sql;
        }
    });
    $this->postJson(route('open.forms.workspace.update', [$this->moveForm, $this->moveOrigin]), [
        'expected_revision' => $this->moveForm->definition_revision,
    ])->assertOk()->assertHeader('ETag', $this->moveForm->definitionEtag())
        ->assertJsonPath('form.definition_revision', $this->moveForm->definition_revision);
    $this->moveForm->update(['title' => 'Ordinary edit']);
    expect($inventoryQueries)->toBe([])
        ->and($this->moveForm->fresh()->title)->toBe('Ordinary edit')
        ->and($this->moveForm->fresh()->definition_revision)->toBe($before['form']['definition_revision'] + 1)
        ->and($this->moveForm->fresh()->workspace_id)->toBe($this->moveOrigin->id);
    $after = managedMoveSnapshot($this->moveForm);
    unset($before['form'], $after['form'], $before['audits'], $after['audits']);
    expect($after)->toBe($before);
});

it('allows moves without matching inventory and retains destination entitlement coercion', function (string $files) {
    if ($files === 'unrelated') {
        $other = $this->createForm($this->moveActor, $this->moveOrigin, ['visibility' => 'draft']);
        $other->submissions()->create(['data' => [], 'status' => 'completed']);
        managedMoveInventory($other);
    } elseif ($files === 'legacy') {
        FormSubmissionFile::create([
            'form_submission_id' => $this->moveForm->submissions()->sole()->id,
            'workspace_id' => $this->moveOrigin->id, 'disk' => 'local', 'path' => 'legacy/proof.txt',
            'path_hash' => hash('sha256', 'legacy/proof.txt'),
        ]);
    }
    $inventory = DB::table('submission_file_objects')->get()->all();
    $this->postJson(route('open.forms.workspace.update', [$this->moveForm, $this->moveDestination]), [
        'expected_revision' => $this->moveForm->definition_revision,
    ])->assertOk()
        ->assertJsonPath('form.workspace_id', $this->moveDestination->id)
        ->assertJsonPath('form.definition_revision', $this->moveForm->definition_revision + 1);
    $fresh = $this->moveForm->fresh();
    expect($fresh->no_branding)->toBeFalse()->and($fresh->enable_ip_tracking)->toBeFalse()
        ->and(DB::table('submission_file_objects')->get()->all())->toEqual($inventory);
})->with(['none', 'legacy', 'unrelated']);

it('preserves missing and stale move preconditions before the inventory check', function () {
    managedMoveInventory($this->moveForm);
    $before = managedMoveSnapshot($this->moveForm);
    $route = route('open.forms.workspace.update', [$this->moveForm, $this->moveDestination]);
    $this->postJson($route)->assertStatus(428)->assertJsonPath('code', 'form_revision_required');
    $this->postJson($route, ['expected_revision' => $this->moveForm->definition_revision + 1])
        ->assertStatus(412)->assertJsonPath('code', 'form_revision_conflict');
    expect(managedMoveSnapshot($this->moveForm))->toBe($before);
});

it('conceals managed inventory from source and destination nonmembers', function (string $denied) {
    $outsider = $this->createUser();
    $foreign = $this->createUserWorkspace($outsider);
    $form = $this->moveForm;
    $destination = $foreign;
    if ($denied === 'source') {
        $form = $this->createForm($outsider, $foreign, ['visibility' => 'draft'])->fresh();
        $form->submissions()->create(['data' => [], 'status' => 'completed']);
        $destination = $this->moveDestination;
    }
    managedMoveInventory($form);
    $before = managedMoveSnapshot($form);
    $this->postJson(route('open.forms.workspace.update', [$form, $destination]), [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertForbidden()->assertJsonMissingPath('errors.workspace_id')
        ->assertJsonMissingPath('definition_revision')->assertHeaderMissing('ETag');
    expect(managedMoveSnapshot($form))->toBe($before);
})->with(['source', 'destination']);

it('keeps maintained builder moves rejected before issuing an update', function (string $writer) {
    managedMoveInventory($this->moveForm);
    $before = managedMoveSnapshot($this->moveForm);
    expect(fn () => match ($writer) {
        'update' => Form::whereKey($this->moveForm->id)->update(['workspace_id' => $this->moveDestination->id]),
        'increment' => Form::whereKey($this->moveForm->id)->increment('workspace_id'),
        'upsert' => Form::query()->upsert([
            ['id' => $this->moveForm->id, 'workspace_id' => $this->moveDestination->id],
        ], ['id'], ['workspace_id']),
    })->toThrow(LogicException::class)
        ->and(managedMoveSnapshot($this->moveForm))->toBe($before);
})->with(['update', 'increment', 'upsert']);

it('does not bypass an uninstalled inventory schema for a cross-workspace write', function () {
    $before = $this->moveForm->getAttributes();
    Schema::rename('submission_file_objects', 'submission_file_objects_uninstalled');
    try {
        $this->moveForm->workspace_id = $this->moveDestination->id;
        expect(fn () => $this->moveForm->saveQuietly())->toThrow(\Illuminate\Database\QueryException::class);
        expect($this->moveForm->fresh()->getAttributes())->toBe($before);
    } finally {
        Schema::rename('submission_file_objects_uninstalled', 'submission_file_objects');
    }
});

it('preserves a late save veto and does not synthesize a successful model move', function () {
    $before = $this->moveForm->getAttributes();
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::saving(fn () => false);
        $this->moveForm->workspace_id = $this->moveDestination->id;
        expect($this->moveForm->save())->toBeFalse()
            ->and($this->moveForm->fresh()->getAttributes())->toBe($before);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    $this->moveForm->refresh();
    $this->moveForm->workspace_id = $this->moveDestination->id;
    expect($this->moveForm->save())->toBeTrue()
        ->and($this->moveForm->fresh()->definition_revision)->toBe($before['definition_revision'] + 1);
});
