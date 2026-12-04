<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\EmailContextBuilder;
use Illuminate\Support\Facades\Mail;

it('backfills legacy mode from evidence rather than assuming a paused simulation was live', function (string $status, ?string $history, bool $shadow) {
    Mail::fake();
    config()->set('email.send_window.categories', []);
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->create(['status' => EmailTemplate::STATUS_ACTIVE]);
    $automation = EmailAutomation::factory()->create(['status' => $status]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);
    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'current_position' => 2,
        'next_run_at' => now()->addHour(),
        'context' => app(EmailContextBuilder::class)->forUser($user),
    ]);

    if ($history !== null) {
        EmailMessage::factory()->create([
            'email_automation_run_id' => $run->id,
            'status' => $history,
            'sent_at' => $history === EmailMessage::STATUS_SENT ? now() : null,
        ]);
    }

    $migration = require database_path('migrations/2026_09_05_100000_pin_email_automation_run_shadow_mode.php');
    $migration->down();
    $migration->up();

    expect($run->fresh()->is_shadow)->toBe($shadow);

    $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
    Mail::assertSentCount($shadow ? 0 : 1);
})->with([
    'paused with no send history' => ['paused', null, true],
    'paused with shadow history' => ['paused', 'shadow', true],
    'active with shadow history' => ['active', 'shadow', true],
    'active with unknown enrollment mode' => ['active', null, true],
    'confirmed live' => ['active', 'sent', false],
    'confirmed live but paused' => ['paused', 'sent', false],
    'currently simulated' => ['shadow', 'sent', true],
]);
