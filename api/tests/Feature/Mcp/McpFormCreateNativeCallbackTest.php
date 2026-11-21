<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormCreated;
use App\Jobs\Forms\CheckFormSafety;
use App\Jobs\Marketing\SendMetaConversion;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Marketing\RecordFirstFormConversion;
use App\Models\AdminAuditLog;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Forms\Form;
use App\Models\Mcp\McpFormCreationClaim;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Marketing\MetaConversions;
use App\Service\Mcp\Operations\OperationException;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpFormCreation;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->creationRealQueue = Queue::getFacadeRoot();
    McpFormCreation::configure();
    config([
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'sqlite',
        'queue.connections.database.retry_after' => 360,
        'queue.failed.database' => 'sqlite',
        'email.automations.enabled' => true,
        'audit.enabled' => true,
        'audit.categories.form' => true,
        'audit.sample_rates.form' => 1.0,
        'services.meta_conversions.pixel_id' => 'synthetic-pixel',
        'services.meta_conversions.access_token' => 'synthetic-provider-secret',
    ]);
    $this->creationMarketing = new class () extends MetaConversions {
        public int $formCalls = 0;

        public function recordFirstForm(Form $form, ?Request $request = null): ?string
        {
            $this->formCalls++;

            return parent::recordFirstForm($form, $request);
        }
    };
    app()->instance(MetaConversions::class, $this->creationMarketing);
});

function mcpCreationRealCallbacks(): void
{
    Queue::swap(test()->creationRealQueue);
    expect(Queue::getFacadeRoot())->toBeInstanceOf(\Illuminate\Queue\QueueManager::class)
        ->and(Queue::connection())->toBeInstanceOf(\Illuminate\Queue\DatabaseQueue::class)
        ->and(Event::getFacadeRoot())->toBeInstanceOf(\Illuminate\Events\Dispatcher::class);
    $request = Request::create('/ordinary');
    $request->headers->set(MetaConversions::MARKETING_CONSENT_HEADER, 'granted');
    app()->instance('request', $request);
}

function mcpCreationQueuedJobs(): Collection
{
    return DB::table('jobs')->orderBy('id')->pluck('payload')
        ->map(fn ($payload) => json_decode($payload, true, flags: JSON_THROW_ON_ERROR));
}

function mcpCreationQueuedNames(): array
{
    return mcpCreationQueuedJobs()->pluck('displayName')->all();
}

it('retains real native audit and mandatory safety while explicitly suppressing configured optional creation effects', function () {
    $fixture = McpFormCreation::fixture();
    $creationJourney = EmailAutomation::factory()->create([
        'name' => 'Real creation journey', 'trigger_event' => 'form.created', 'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $publicationJourney = EmailAutomation::factory()->create([
        'name' => 'Real publication journey', 'trigger_event' => 'form.published', 'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $captured = null;
    Event::listen(FormCreated::class, function (FormCreated $event) use (&$captured): void {
        $captured = $event;
    });
    mcpCreationRealCallbacks();
    $created = McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $form = Form::findOrFail($created->result->form_id);
    expect($captured)->toBeInstanceOf(FormCreated::class)
        ->and($captured->suppressesOptionalCreationEffects())->toBeTrue()
        ->and($this->creationMarketing->formCalls)->toBe(0)
        ->and(mcpCreationQueuedNames())->toBe([CheckFormSafety::class])
        ->and(DB::table('form_email_events')->where('form_id', $form->id)->count())->toBe(0)
        ->and(EmailAutomationRun::whereIn('email_automation_id', [$creationJourney->id, $publicationJourney->id])->count())->toBe(0);
    $jobs = mcpCreationQueuedJobs();
    $job = $jobs->sole(fn (array $job) => $job['displayName'] === CheckFormSafety::class);
    expect($job['data']['command'])->toBe(serialize(new CheckFormSafety($form->id)))
        ->and($job['timeout'])->toBe(300)
        ->and($job['maxTries'])->toBe(1);
    foreach (DB::table('jobs')->pluck('payload') as $payload) {
        expect($payload)->not->toContain($form->title, $fixture['tokens']['access_token'], 'synthetic-provider-secret');
    }
    $audit = AdminAuditLog::where('action', 'form.created')->where('target_id', $form->id)->sole();
    expect($audit->actor_id)->toBe($fixture['user']->id)
        ->and($audit->actor_type)->toBe(AdminAuditLog::ACTOR_USER);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();

    // A subsequent ordinary publication remains its own real native workflow.
    $form->update(['visibility' => 'public', 'published_at' => now()]);
    expect(DB::table('form_email_events')->where('form_id', $form->id)->where('event_key', 'form.published')->count())->toBe(1)
        ->and(EmailAutomationRun::where('email_automation_id', $publicationJourney->id)->count())->toBe(1);
});

it('preserves the captured profile through actual event serialization rehydration and later native edits', function () {
    $fixture = McpFormCreation::fixture();
    $captured = null;
    Event::listen(FormCreated::class, function (FormCreated $event) use (&$captured): void {
        $captured = $event;
    });
    mcpCreationRealCallbacks();
    $created = McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $serialized = serialize($captured);
    $form = Form::findOrFail($created->result->form_id);
    $form->update(['title' => 'Later edit', 'visibility' => 'public', 'published_at' => now()]);
    $rehydrated = unserialize($serialized);
    expect($rehydrated->form->title)->toBe('Later edit')
        ->and($rehydrated->suppressesOptionalCreationEffects())->toBeTrue()
        ->and($rehydrated->creationContext->formId)->toBe($form->id)
        ->and(app(AnnounceFormLifecycle::class)->shouldQueue($rehydrated))->toBeFalse();
    $before = DB::table('jobs')->count();
    app(AnnounceFormLifecycle::class)->created($rehydrated);
    app(RecordFirstFormConversion::class)->handle($rehydrated);
    expect(DB::table('jobs')->count())->toBe($before)
        ->and($this->creationMarketing->formCalls)->toBe(0)
        ->and(DB::table('form_email_events')->where('form_id', $form->id)->where('event_key', 'form.created')->count())->toBe(0)
        ->and(app(AnnounceFormLifecycle::class)->shouldQueue(new FormSubmitted($form, [])))->toBeTrue();
});

it('does not leak suppression to a subsequent ordinary create and retains its configured marketing and journey behavior', function () {
    $fixture = McpFormCreation::fixture();
    mcpCreationRealCallbacks();
    McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $other = $this->createUser();
    $workspace = $this->createUserWorkspace($other);
    // Activation is reported only for the creator's own save.
    $this->actingAs($other, 'api');
    $journey = EmailAutomation::factory()->create([
        'name' => 'Ordinary creation control', 'trigger_event' => 'form.created', 'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $ordinary = app(FormDefinitionOperations::class)->create($other, $workspace, [
        'title' => 'Ordinary control', 'visibility' => 'draft', 'properties' => [],
    ])['form'];
    $event = new FormCreated($ordinary);
    expect($event->creationContext)->toBeNull()
        ->and($event->suppressesOptionalCreationEffects())->toBeFalse()
        ->and(app(AnnounceFormLifecycle::class)->shouldQueue($event))->toBeTrue()
        ->and($this->creationMarketing->formCalls)->toBe(1)
        ->and(mcpCreationQueuedNames())->toContain(CheckFormSafety::class, SendMetaConversion::class);
    // Run the actual ordinary queued listener without a delivery worker or any provider request.
    app(AnnounceFormLifecycle::class)->created(unserialize(serialize($event)));
    expect(DB::table('form_email_events')->where('form_id', $ordinary->id)->where('event_key', 'form.created')->count())->toBe(1)
        ->and(EmailAutomationRun::where('email_automation_id', $journey->id)->count())->toBe(1);
    Http::assertNothingSent();
});

it('treats old serialized events without the new property as ordinary rather than erasing their callbacks', function () {
    $fixture = McpFormCreation::fixture();
    $form = app(FormDefinitionOperations::class)->create($fixture['user'], $fixture['workspace'], [
        'title' => 'Legacy queued event', 'visibility' => 'draft', 'properties' => [],
    ])['form'];
    $old = (new ReflectionClass(FormCreated::class))->newInstanceWithoutConstructor();
    $old->form = $form;
    $restored = unserialize(serialize($old));
    expect($restored->suppressesOptionalCreationEffects())->toBeFalse()
        ->and(app(AnnounceFormLifecycle::class)->shouldQueue($restored))->toBeTrue();
});

it('does not commit safety jobs audits or optional callbacks after a real domain rollback', function () {
    $fixture = McpFormCreation::fixture();
    $reached = false;
    mcpCreationRealCallbacks();
    Event::listen('eloquent.updated: '.McpOperation::class, function (McpOperation $operation) use (&$reached): void {
        if ($operation->operation_type === 'forms.create' && $operation->state === 'succeeded') {
            $reached = true;
            DB::table('mcp_form_creation_claims')->where('source_operation_id', $operation->id)
                ->update(['result_hash' => str_repeat('0', 64)]);
        }
    });
    expect(fn () => McpFormCreation::start($fixture, McpFormCreation::input($fixture)))->toThrow(OperationException::class)
        ->and($reached)->toBeTrue()
        ->and(Form::count())->toBe(0)->and(McpOperation::count())->toBe(0)->and(McpFormCreationClaim::count())->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(AdminAuditLog::where('action', 'form.created')->count())->toBe(0)
        ->and($this->creationMarketing->formCalls)->toBe(0);
});
