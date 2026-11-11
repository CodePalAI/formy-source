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
use Tests\Helpers\McpFormUnpublish;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->unpublishRealQueue = Queue::getFacadeRoot();
    McpFormUnpublish::configure();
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

function mcpUnpublishNativeQueue(): void
{
    Queue::swap(test()->unpublishRealQueue);
    app()->instance('request', Request::create('/ordinary'));
}

it('keeps real private safety work and canonical native audit attribution without starting a configured publication journey', function () {
    $fixture = McpFormUnpublish::fixture(formAttributes: ['published_at' => null]);
    $automation = EmailAutomation::factory()->create([
        'name' => 'Actual publication control', 'trigger_event' => 'form.published', 'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    mcpUnpublishNativeQueue();
    $beforePublished = $fixture['form']->fresh()->getRawOriginal('published_at');
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    expect(DB::table('jobs')->count())->toBe(0);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $job = DB::table('jobs')->sole();
    $payload = json_decode($job->payload, true, flags: JSON_THROW_ON_ERROR);
    expect($payload['displayName'])->toBe(CheckFormSafety::class)
        ->and($payload['data']['command'])->toBe(serialize(new CheckFormSafety($fixture['form']->id)))
        ->and($payload['timeout'])->toBe(300)
        ->and($payload['maxTries'])->toBe(1)
        ->and($job->payload)->not->toContain($fixture['tokens']['access_token'], $fixture['form']->title)
        ->and($fixture['form']->fresh()->getRawOriginal('published_at'))->toBe($beforePublished)
        ->and(DB::table('form_email_events')->where('form_id', $fixture['form']->id)->where('event_key', 'form.published')->count())->toBe(0)
        ->and(EmailAutomationRun::where('email_automation_id', $automation->id)->count())->toBe(0);
    $audit = AdminAuditLog::where('action', 'form.visibility_changed')->where('target_id', $fixture['form']->id)->latest('id')->firstOrFail();
    expect($audit->actor_id)->toBe($fixture['user']->id)
        ->and($audit->actor_type)->toBe(AdminAuditLog::ACTOR_USER);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();

    $fixture['form']->fresh()->update(['visibility' => 'public', 'published_at' => now()]);
    expect(DB::table('form_email_events')->where('form_id', $fixture['form']->id)->where('event_key', 'form.published')->count())->toBe(1)
        ->and(EmailAutomationRun::where('email_automation_id', $automation->id)->count())->toBe(1);
});

it('does not persist a real safety job for an approved no-op or rolled-back batch', function (bool $rollback) {
    $fixture = McpFormUnpublish::fixture(formAttributes: ['visibility' => $rollback ? 'public' : 'draft']);
    $input = McpFormUnpublish::arguments($fixture);
    $second = null;
    if ($rollback) {
        $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'public']);
        $input->targets[] = (object) ['form_id' => $second->id, 'expected_revision' => 1];
    }
    $before = $fixture['form']->fresh()->getAttributes();
    mcpUnpublishNativeQueue();
    $started = McpFormUnpublish::start($fixture, $input);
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
        ->and(AdminAuditLog::whereIn('action', ['form.updated', 'form.visibility_changed'])
            ->where('target_id', $fixture['form']->id)->count())->toBe(0);
})->with([false, true]);

it('retains the finite safety queue guard rather than suppressing callbacks to make an unpublish succeed', function () {
    $fixture = McpFormUnpublish::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    mcpUnpublishNativeQueue();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    config(['queue.connections.database.retry_after' => 300]);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(500);
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(McpOperations::operation($started)->committed_at)->toBeNull()
        ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
});
