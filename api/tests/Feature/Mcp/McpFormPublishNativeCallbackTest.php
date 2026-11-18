<?php

use App\Exceptions\FormRevisionException;
use App\Jobs\Forms\CheckFormSafety;
use App\Models\AdminAuditLog;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Forms\Form;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpFormPublish;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->publishRealQueue = Queue::getFacadeRoot();
    McpFormPublish::configure();
    config([
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'sqlite',
        'queue.connections.database.retry_after' => 360,
        'queue.failed.database' => 'sqlite',
        'email.automations.enabled' => true,
        'audit.enabled' => true,
        'audit.categories.form' => true,
        'audit.sample_rates.form' => 1.0,
    ]);
});

function mcpPublishNativeQueue(): void
{
    Queue::swap(test()->publishRealQueue);
    app()->instance('request', Request::create('/ordinary'));
}

function mcpPublishSafetyJobs(): array
{
    return DB::table('jobs')->get()->filter(fn ($job) => json_decode($job->payload, true, flags: JSON_THROW_ON_ERROR)['displayName'] === CheckFormSafety::class)->values()->all();
}

function mcpPublishAnnouncements(Form $form): int
{
    return DB::table('form_email_events')->where('form_id', $form->id)->where('event_key', 'form.published')->count();
}

it('announces a first publication through the native journey with private safety work and canonical audit attribution', function () {
    $fixture = McpFormPublish::fixture();
    $automation = EmailAutomation::factory()->create([
        'name' => 'Actual publication control', 'trigger_event' => 'form.published', 'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    mcpPublishNativeQueue();
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    expect(DB::table('jobs')->count())->toBe(0)
        ->and(mcpPublishAnnouncements($fixture['form']))->toBe(0);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $safety = mcpPublishSafetyJobs();
    expect($safety)->toHaveCount(1);
    $payload = json_decode($safety[0]->payload, true, flags: JSON_THROW_ON_ERROR);
    expect($payload['data']['command'])->toBe(serialize(new CheckFormSafety($fixture['form']->id)))
        ->and($payload['timeout'])->toBe(300)
        ->and($payload['maxTries'])->toBe(1);
    foreach (DB::table('jobs')->pluck('payload') as $queued) {
        expect($queued)->not->toContain($fixture['tokens']['access_token'], $fixture['form']->title);
    }
    expect($fixture['form']->fresh()->published_at)->not->toBeNull()
        ->and(DB::table('form_email_events')->where('form_id', $fixture['form']->id)->where('event_key', 'form.published')
            ->whereNotNull('processed_at')->count())->toBe(1)
        ->and(EmailAutomationRun::where('email_automation_id', $automation->id)->count())->toBe(1);
    $audit = AdminAuditLog::where('action', 'form.visibility_changed')->where('target_id', $fixture['form']->id)->latest('id')->firstOrFail();
    expect($audit->actor_id)->toBe($fixture['user']->id)
        ->and($audit->actor_type)->toBe(AdminAuditLog::ACTOR_USER);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
});

it('does not announce a republished form a second time', function () {
    $fixture = McpFormPublish::fixture(formAttributes: ['visibility' => 'closed', 'published_at' => now()->subWeek()]);
    $automation = EmailAutomation::factory()->create([
        'name' => 'Actual publication control', 'trigger_event' => 'form.published', 'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    mcpPublishNativeQueue();
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    expect($fixture['form']->fresh()->visibility)->toBe('public')
        ->and(mcpPublishSafetyJobs())->toHaveCount(1)
        ->and(mcpPublishAnnouncements($fixture['form']))->toBe(0)
        ->and(EmailAutomationRun::where('email_automation_id', $automation->id)->count())->toBe(0);
});

it('does not persist safety work or an announcement for an approved no-op or rolled-back batch', function (bool $rollback) {
    $fixture = McpFormPublish::fixture(formAttributes: ['visibility' => $rollback ? 'draft' : 'public']);
    $input = McpFormPublish::arguments($fixture);
    $second = null;
    if ($rollback) {
        $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
        $input->targets[] = (object) ['form_id' => $second->id, 'expected_revision' => 1];
    }
    $before = $fixture['form']->fresh()->getAttributes();
    mcpPublishNativeQueue();
    $started = McpFormPublish::start($fixture, $input);
    $bound = McpOperations::bind($fixture, $started);
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        if ($second) {
            Form::updating(function (Form $form) use ($second): void {
                if ($form->id === $second->id) {
                    throw new FormRevisionException('form_revision_conflict', 412, $form);
                }
            });
        }
        McpOperations::approve($fixture, $started, $bound)->assertStatus($rollback ? 409 : 200);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    expect(DB::table('jobs')->count())->toBe(0)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(mcpPublishAnnouncements($fixture['form']))->toBe(0)
        ->and(AdminAuditLog::whereIn('action', ['form.updated', 'form.visibility_changed'])
            ->where('target_id', $fixture['form']->id)->count())->toBe(0);
})->with([false, true]);

it('retains the finite safety queue guard rather than suppressing callbacks to make a publish succeed', function () {
    $fixture = McpFormPublish::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    mcpPublishNativeQueue();
    $started = McpFormPublish::start($fixture, McpFormPublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    config(['queue.connections.database.retry_after' => 300]);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(500);
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(mcpPublishAnnouncements($fixture['form']))->toBe(0)
        ->and(McpOperations::operation($started)->committed_at)->toBeNull()
        ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
});
