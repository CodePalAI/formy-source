<?php

use App\Listeners\Forms\FormIntegrationCreatedHandler;
use App\Events\Models\FormIntegrationCreated;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormZapierWebhook;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

function parentFenceIntegration(Form $form, string $kind)
{
    return $kind === 'legacy-hook'
        ? new FormZapierWebhook(['form_id' => $form->id, 'hook_url' => 'https://example.test/hook'])
        : new FormIntegration([
            'form_id' => $form->id, 'integration_id' => 'email', 'status' => 'inactive',
            'data' => (object) [], 'logic' => (object) [],
        ]);
}

beforeEach(function () {
    $this->parentQueue = app('queue');
    Queue::fake();
    Http::preventStrayRequests();
    $this->parentActor = $this->createUser();
    $this->parentWorkspace = $this->createUserWorkspace($this->parentActor);
    $this->parentForm = $this->createForm($this->parentActor, $this->parentWorkspace, ['visibility' => 'draft']);
});

it('fences normal and quiet topology writes without advancing the parent definition', function (string $kind, bool $quiet) {
    $integration = parentFenceIntegration($this->parentForm, $kind);
    $quiet ? $integration->saveQuietly() : $integration->save();
    $integration->delete();
    $quiet ? $integration->restoreQuietly() : $integration->restore();

    expect($integration->fresh()->trashed())->toBeFalse()
        ->and($this->parentForm->fresh()->definition_revision)->toBe(1);
})->with(['integration', 'legacy-hook'])->with([false, true]);

it('rejects a new row or restore against a now-trashed parent including quiet writes', function (string $kind, bool $quiet) {
    $existing = parentFenceIntegration($this->parentForm, $kind);
    $existing->save();
    $existing->delete();
    $this->parentForm->delete();
    $new = parentFenceIntegration($this->parentForm, $kind);

    expect(fn () => $quiet ? $new->saveQuietly() : $new->save())->toThrow(ModelNotFoundException::class)
        ->and(fn () => $quiet ? $existing->restoreQuietly() : $existing->restore())->toThrow(ModelNotFoundException::class)
        ->and($existing->newQuery()->withTrashed()->count())->toBe(1)
        ->and($existing->fresh()->trashed())->toBeTrue();
})->with(['integration', 'legacy-hook'])->with([false, true]);

it('does not permit silent existing-row reparenting', function (string $kind) {
    $integration = parentFenceIntegration($this->parentForm, $kind);
    $integration->save();
    $other = $this->createForm($this->parentActor, $this->parentWorkspace, ['visibility' => 'draft']);
    $integration->form_id = $other->id;

    expect(fn () => $integration->save())->toThrow(LogicException::class)
        ->and($integration->fresh()->form_id)->toBe($this->parentForm->id);
})->with(['integration', 'legacy-hook']);

it('retains the native exact-timestamp parent restore cascade', function () {
    $active = parentFenceIntegration($this->parentForm, 'integration');
    $active->save();
    $removed = parentFenceIntegration($this->parentForm, 'integration');
    $removed->save();
    $removed->delete();
    $this->travel(1)->minutes();
    $this->parentForm->delete();
    expect($active->fresh()->trashed())->toBeTrue();
    $this->parentForm->restore();

    expect($active->fresh()->trashed())->toBeFalse()
        ->and($removed->fresh()->trashed())->toBeTrue()
        ->and($this->parentForm->fresh()->definition_revision)->toBe(3);
});

it('holds its persistence transaction through created and restored callbacks', function (string $kind) {
    $model = parentFenceIntegration($this->parentForm, $kind);
    $dispatcher = $model::getEventDispatcher();
    $levels = [];
    try {
        $model::setEventDispatcher(clone $dispatcher);
        $model::created(function () use (&$levels): void {
            $levels[] = DB::transactionLevel();
        });
        $model::restored(function () use (&$levels): void {
            $levels[] = DB::transactionLevel();
        });
        $model->save();
        $model->delete();
        $model->restore();
        expect($levels)->toHaveCount(2);
        foreach ($levels as $level) {
            expect($level)->toBeGreaterThan(0);
        }
    } finally {
        $model::setEventDispatcher($dispatcher);
    }
})->with(['integration', 'legacy-hook']);

it('rejects an incompatible nested parent and releases its scoped state after rollback', function () {
    $other = $this->createForm($this->parentActor, $this->parentWorkspace, ['visibility' => 'draft']);
    $dispatcher = FormIntegration::getEventDispatcher();
    try {
        FormIntegration::setEventDispatcher(clone $dispatcher);
        FormIntegration::creating(function (FormIntegration $integration) use ($other): void {
            if ($integration->form_id === $this->parentForm->id) {
                parentFenceIntegration($other, 'integration')->save();
            }
        });
        expect(fn () => parentFenceIntegration($this->parentForm, 'integration')->save())->toThrow(LogicException::class)
            ->and(FormIntegration::query()->count())->toBe(0);
    } finally {
        FormIntegration::setEventDispatcher($dispatcher);
    }
    parentFenceIntegration($other, 'integration')->save();
    expect(FormIntegration::query()->count())->toBe(1);
});

it('does not acquire a new User lock from inside an unowned model parent scope', function () {
    $dispatcher = FormIntegration::getEventDispatcher();
    try {
        FormIntegration::setEventDispatcher(clone $dispatcher);
        FormIntegration::creating(function (): void {
            app(FormDefinitionOperations::class)->withLiveForm(
                $this->parentActor,
                $this->parentForm,
                fn () => null,
                'manageIntegrations',
            );
        });
        expect(fn () => parentFenceIntegration($this->parentForm, 'integration')->save())->toThrow(LogicException::class)
            ->and(FormIntegration::query()->count())->toBe(0);
    } finally {
        FormIntegration::setEventDispatcher($dispatcher);
    }
});

it('allows same-root nesting but rejects a different actor or form before taking lower locks', function () {
    $definitions = app(FormDefinitionOperations::class);
    $other = $this->createForm($this->parentActor, $this->parentWorkspace, ['visibility' => 'draft']);
    $otherWorkspace = $this->createUserWorkspace($this->parentActor);
    $colleague = $this->createUser();
    $colleague->workspaces()->attach($this->parentWorkspace->id, ['role' => 'admin']);
    $definitions->withLiveForm($this->parentActor, $this->parentForm, function (Form $locked) use ($definitions, $other, $otherWorkspace, $colleague): void {
        $definitions->withLiveForm($this->parentActor, $locked, function (Form $same): void {
            parentFenceIntegration($same, 'integration')->save();
        }, 'manageIntegrations');
        expect(fn () => $definitions->withLiveForm($this->parentActor, $other, fn () => null, 'manageIntegrations'))
            ->toThrow(LogicException::class)
            ->and(fn () => $definitions->withLiveForm($colleague, $locked, fn () => null, 'manageIntegrations'))
            ->toThrow(LogicException::class)
            ->and(fn () => $definitions->locked(
                $this->parentActor,
                $locked,
                1,
                fn () => null,
                additionalWorkspaceIds: [$otherWorkspace->id],
            ))
            ->toThrow(LogicException::class);
    }, 'manageIntegrations');
    expect(FormIntegration::query()->count())->toBe(1);
});

it('reauthorizes actor and live parent without fabricating a definition precondition', function () {
    $outsider = $this->createUser();
    $write = fn (Form $form) => parentFenceIntegration($form, 'integration')->save();
    expect(fn () => app(FormDefinitionOperations::class)->withLiveForm($outsider, $this->parentForm, $write, 'manageIntegrations'))
        ->toThrow(AuthorizationException::class);
    $this->parentForm->delete();
    expect(fn () => app(FormDefinitionOperations::class)->withLiveForm($this->parentActor, $this->parentForm, $write, 'manageIntegrations'))
        ->toThrow(ModelNotFoundException::class)
        ->and(FormIntegration::query()->count())->toBe(0);
});

it('enqueues the actual created listener only after commit and drops it on rollback', function () {
    Queue::swap($this->parentQueue);
    config(['queue.default' => 'database', 'queue.connections.database.after_commit' => false]);
    $createdJobs = fn () => DB::table('jobs')->get()->filter(
        fn ($row) => json_decode($row->payload, true, flags: JSON_THROW_ON_ERROR)['displayName'] === FormIntegrationCreatedHandler::class,
    )->count();

    DB::beginTransaction();
    parentFenceIntegration($this->parentForm, 'integration')->save();
    expect($createdJobs())->toBe(0);
    DB::rollBack();
    expect($createdJobs())->toBe(0)->and(FormIntegration::query()->count())->toBe(0);

    DB::beginTransaction();
    parentFenceIntegration($this->parentForm, 'integration')->save();
    expect($createdJobs())->toBe(0);
    DB::commit();
    expect($createdJobs())->toBe(1);
    $processed = [];
    Event::listen(JobProcessing::class, function (JobProcessing $event) use (&$processed): void {
        $processed[] = [$event->job->resolveName(), DB::transactionLevel()];
    });
    $this->artisan('queue:work', [
        'connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1,
    ])->assertExitCode(0);
    expect($processed)->toBe([[FormIntegrationCreatedHandler::class, 0]])
        ->and(DB::table('failed_jobs')->count())->toBe(0);
    Http::assertNothingSent();
});

it('builds the native create response after committed callbacks have refreshed the integration', function () {
    $this->actingAs($this->parentActor, 'api');
    Event::listen(FormIntegrationCreated::class, function (FormIntegrationCreated $event): void {
        DB::afterCommit(fn () => $event->formIntegration->update(['status' => 'inactive']));
    });
    $response = $this->postJson(route('open.forms.integrations.create', $this->parentForm), [
        'integration_id' => 'email', 'status' => 'active', 'logic' => null,
        'data' => [
            'send_to' => $this->parentActor->email, 'sender_name' => 'Fixture',
            'subject' => 'Fixture', 'email_content' => 'Fixture',
            'include_submission_data' => false, 'include_hidden_fields_submission_data' => false,
            'reply_to' => null,
        ],
    ])->assertOk()->assertJsonPath('form_integration.status', 'inactive');

    expect(FormIntegration::findOrFail($response->json('form_integration.id'))->status)->toBe('inactive')
        ->and($this->parentForm->fresh()->definition_revision)->toBe(1);
});
