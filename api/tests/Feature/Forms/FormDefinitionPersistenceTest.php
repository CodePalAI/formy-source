<?php

use App\Events\Forms\FormSaved;
use App\Jobs\Forms\CheckFormSafety;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormDraftChangeService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

it('rolls back a cancelled shared definition save and permits an unchanged-revision retry', function (string $writer, string $event) {
    $realQueue = Queue::getFacadeRoot();
    Queue::fake();
    Mail::fake();
    Http::preventStrayRequests();
    $actor = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($actor);
    $form = $this->createForm($actor, $workspace, [
        'title' => 'Original title',
        'visibility' => 'draft',
        'properties' => [
            ['id' => 'note', 'type' => 'text', 'name' => 'Note'],
            ['id' => 'email', 'type' => 'email', 'name' => 'Email'],
        ],
    ]);
    $definitions = app(FormDefinitionOperations::class);
    app(EmailFieldSubmissionCopyService::class)->configure($actor, $form, $form->definition_revision, 'email', true);
    $form->refresh();
    $batchId = (string) Str::uuid();
    $definitions->replace($actor, $form, $form->definition_revision, array_replace(
        $definitions->editableData($form),
        ['title' => 'Current title'],
    ), $batchId);
    $form->refresh();
    $version = $form->versions()->where('batch_id', $batchId)->firstOrFail();
    $integration = $form->integrations()->where('integration_id', 'email')->firstOrFail();
    $before = $form->getAttributes();
    $beforeIntegration = $integration->getAttributes();
    $beforeVersions = $form->versions()->orderBy('id')->get()->map->getAttributes()->all();
    $revision = $form->definition_revision;
    $input = array_replace($definitions->editableData($form), [
        'title' => 'Cancelled title',
        'properties' => [$form->properties[0]],
    ]);
    $save = fn () => match ($writer) {
        'replacement' => $definitions->replace($actor, $form, $revision, $input),
        'draft' => app(FormDraftChangeService::class)->apply($actor, $form, $revision, [
            'title' => 'Cancelled title',
            'operations' => [['action' => 'delete', 'id' => 'email']],
        ]),
        'version' => $definitions->restoreVersion($actor, $form, $revision, $version),
        'batch' => $definitions->restoreBatch($actor, $form, $revision, $version),
        'rest' => $this->putJson(route('open.forms.update', $form), [
            ...$input, 'expected_revision' => $revision,
        ]),
    };
    $savedEvents = 0;
    Event::listen(FormSaved::class, function () use (&$savedEvents) {
        $savedEvents++;
    });
    config([
        'app.debug' => false,
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'sqlite',
        'queue.connections.database.retry_after' => 360,
        'queue.failed.database' => 'sqlite',
    ]);
    Queue::swap($realQueue);
    $attempts = [];
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::{$event}(function (Form $candidate) use ($form, $integration, &$attempts) {
            if ($candidate->id !== $form->id) {
                return null;
            }
            $attempts[] = [
                'revision' => $candidate->definition_revision,
                'versions' => $candidate->versions()->count(),
                'integration' => FormIntegration::withTrashed()->findOrFail($integration->id)->getAttributes(),
            ];

            return false;
        });
        if ($writer === 'rest') {
            $save()->assertStatus(500)->assertJsonMissingPath('form');
        } else {
            expect($save)->toThrow(RuntimeException::class);
        }
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    expect($attempts)->toHaveCount(1)
        ->and($attempts[0]['revision'])->toBe($revision + 1)
        ->and($attempts[0]['versions'])->toBe(count($beforeVersions) + 1)
        ->and($attempts[0]['integration'])->not->toBe($beforeIntegration)
        ->and($form->fresh()->getAttributes())->toBe($before)
        ->and($integration->fresh()->getAttributes())->toBe($beforeIntegration)
        ->and($form->versions()->orderBy('id')->get()->map->getAttributes()->all())->toBe($beforeVersions)
        ->and($savedEvents)->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(0);

    $saved = $save();
    if ($writer === 'rest') {
        $saved->assertOk()->assertJsonPath('status', 'updated')
            ->assertJsonPath('form.definition_revision', $revision + 1);
    } else {
        expect($saved['status'])->toBe('updated')
            ->and($saved['definition_revision'])->toBe($revision + 1);
    }
    $form->refresh();
    $versions = $form->versions()->count();
    $jobs = DB::table('jobs')->get();
    expect($form->definition_revision)->toBe($revision + 1)
        ->and($savedEvents)->toBe(1)
        ->and($jobs->filter(fn ($job) => json_decode($job->payload, true, flags: JSON_THROW_ON_ERROR)['displayName'] === CheckFormSafety::class))
        ->toHaveCount(1);
    $noop = $definitions->replace($actor, $form, $revision + 1, $definitions->editableData($form));
    expect($noop['status'])->toBe('no_op')
        ->and($noop['definition_revision'])->toBe($revision + 1)
        ->and($form->versions()->count())->toBe($versions)
        ->and($savedEvents)->toBe(1)
        ->and(DB::table('jobs')->count())->toBe($jobs->count());
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
})->with(['replacement', 'draft', 'version', 'batch', 'rest'])->with(['saving', 'updating']);
