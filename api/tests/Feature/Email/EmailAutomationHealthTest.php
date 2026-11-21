<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Models\User;

/**
 * The watchdog exists because the engine's own carefulness hides its failures:
 * a run that stops moving produces no error, no retry, and no symptom other
 * than an email nobody received. These tests are about that silence.
 */
/**
 * The JSON report, via Artisan::call — `$this->artisan()` buffers its output
 * separately and leaves Artisan::output() empty.
 */
function healthReport(): array
{
    \Illuminate\Support\Facades\Artisan::call('formy:email:check-automations', ['--json' => true]);

    return json_decode(\Illuminate\Support\Facades\Artisan::output(), true);
}

function healthAutomation(string $key = 'health.test'): EmailAutomation
{
    return EmailAutomation::factory()->create([
        'key' => $key,
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
}

it('is quiet when there is nothing wrong', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.healthy',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    $this->artisan('formy:email:check-automations')
        ->expectsOutputToContain('No stuck runs')
        ->assertExitCode(0);
});

it('reports a send step whose template was archived', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.archived',
        'status' => EmailTemplate::STATUS_ARCHIVED,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    $this->artisan('formy:email:check-automations')->assertExitCode(1);
});

it('reports a send step pointing at a template that does not exist at all', function () {
    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send('lifecycle.never-existed')->create(['position' => 1]);

    $report = healthReport();

    expect($report['healthy'])->toBeFalse()
        ->and($report['broken_steps'])->toHaveCount(1)
        ->and($report['broken_steps'][0]['template_status'])->toBe('missing')
        ->and($report['broken_steps'][0]['template_key'])->toBe('lifecycle.never-existed');
});

it('ignores broken steps on a deleted journey, which cannot send anyway', function () {
    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send('lifecycle.never-existed')->create(['position' => 1]);
    $automation->delete();

    $this->artisan('formy:email:check-automations')->assertExitCode(0);
});

it('ignores broken steps on a draft journey, which has never enrolled anyone', function () {
    $automation = healthAutomation();
    $automation->update(['status' => EmailAutomation::STATUS_DRAFT]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send('lifecycle.never-existed')->create(['position' => 1]);

    $this->artisan('formy:email:check-automations')->assertExitCode(0);
});

it('reports a run that is long past due', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.healthy',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => User::factory()->create()->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'next_run_at' => now()->subHours(3),
    ]);

    $report = healthReport();

    expect($report['stuck_runs'])->toHaveCount(1)
        ->and($report['stuck_runs'][0]['overdue_minutes'])->toBeGreaterThanOrEqual(179);
});

it('does not call a run stuck while it is still within its grace period', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.healthy',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => User::factory()->create()->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'next_run_at' => now()->subMinutes(5),
    ]);

    // Five minutes late is the scheduler doing its job, not a stuck run. A
    // watchdog that fires on normal latency is one the operator learns to mute.
    $this->artisan('formy:email:check-automations')->assertExitCode(0);
});

it('ignores a run that has already finished, however old its due date', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.healthy',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => User::factory()->create()->id,
        'status' => EmailAutomationRun::STATUS_COMPLETED,
        'next_run_at' => now()->subMonth(),
    ]);

    $this->artisan('formy:email:check-automations')->assertExitCode(0);
});

it('counts recent failures so a repeated breakage is visible', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.healthy',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    EmailAutomationRun::factory()->count(3)->for($automation, 'automation')->create([
        'user_id' => User::factory()->create()->id,
        'status' => EmailAutomationRun::STATUS_FAILED,
        'completed_at' => now()->subHours(2),
        'next_run_at' => null,
    ]);

    $report = healthReport();

    expect($report['failed_runs_last_24h'])->toBe(3)
        ->and($report['healthy'])->toBeTrue();
});

it('honours a custom overdue threshold', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.healthy',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = healthAutomation();
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => User::factory()->create()->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'next_run_at' => now()->subMinutes(10),
    ]);

    $this->artisan('formy:email:check-automations --overdue-minutes=5')->assertExitCode(1);
    $this->artisan('formy:email:check-automations --overdue-minutes=60')->assertExitCode(0);
});
