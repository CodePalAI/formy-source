<?php

use App\Enums\SettingsKey;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\Setting;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\EmailBroadcastDispatcher;
use App\Service\Email\EmailDeliverabilityGuard;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Tests\TestHelpers\EmailBroadcastTestHelpers;

uses(EmailBroadcastTestHelpers::class);

beforeEach(function () {
    // The send window is a separate gate with its own tests; leaving it on
    // would make every assertion here depend on the day the suite runs.
    config()->set('email.send_window.categories', []);

    // The breaker's own state is cached for the send path. A test that trips it
    // and immediately asserts would otherwise read the pre-trip verdict.
    config()->set('email.deliverability.cache_seconds', 0);

    config()->set('email.deliverability.minimum_volume', 10);
    config()->set('email.deliverability.bounce_rate', 5.0);
    config()->set('email.deliverability.complaint_rate', 0.1);

    $this->guard = app(EmailDeliverabilityGuard::class);
});

/**
 * Attempted sends with a given number of them ending badly.
 */
function ledgerWindow(int $total, int $bounced = 0, int $complained = 0): void
{
    $healthy = $total - $bounced - $complained;

    if ($healthy > 0) {
        EmailMessage::factory()->count($healthy)->create([
            'status' => EmailMessage::STATUS_DELIVERED,
        ]);
    }

    if ($bounced > 0) {
        EmailMessage::factory()->count($bounced)->create([
            'status' => EmailMessage::STATUS_BOUNCED,
        ]);
    }

    if ($complained > 0) {
        EmailMessage::factory()->count($complained)->create([
            'status' => EmailMessage::STATUS_COMPLAINED,
        ]);
    }
}

it('allows every category while the rates are healthy', function () {
    ledgerWindow(100, bounced: 1);

    $this->guard->evaluate();

    expect($this->guard->isPaused())->toBeFalse()
        ->and($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeTrue()
        ->and($this->guard->allows(EmailMessage::CATEGORY_LIFECYCLE))->toBeTrue();
});

it('trips when the bounce rate reaches the threshold', function () {
    ledgerWindow(100, bounced: 6);

    $result = $this->guard->evaluate();

    expect($result['tripped'])->toBeTrue()
        ->and($result['state']['reason'])->toBe(EmailDeliverabilityGuard::REASON_BOUNCE_RATE)
        ->and($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeFalse();
});

it('trips when the complaint rate reaches the threshold', function () {
    // 0.1% is a much tighter limit than the bounce one, so a handful of
    // complaints in a large window is already too many.
    ledgerWindow(1000, complained: 2);

    $result = $this->guard->evaluate();

    expect($result['tripped'])->toBeTrue()
        ->and($result['state']['reason'])->toBe(EmailDeliverabilityGuard::REASON_COMPLAINT_RATE);
});

it('reports the complaint rate as the cause when both are breached', function () {
    // Complaints are the more serious signal and the one with the tighter
    // limit, so that is what the operator should be told to look at first.
    ledgerWindow(100, bounced: 20, complained: 5);

    expect($this->guard->evaluate()['state']['reason'])
        ->toBe(EmailDeliverabilityGuard::REASON_COMPLAINT_RATE);
});

it('will not trip below the minimum volume floor', function () {
    // 2 of 5 is 40%, far above the threshold, and means nothing.
    ledgerWindow(5, bounced: 2);

    $result = $this->guard->evaluate();

    expect($result['tripped'])->toBeFalse()
        ->and($result['snapshot']['conclusive'])->toBeFalse()
        ->and($result['snapshot']['bounce_rate'])->toBe(40.0)
        ->and($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeTrue();
});

it('never holds transactional or operational mail', function () {
    ledgerWindow(100, bounced: 50);
    $this->guard->evaluate();

    expect($this->guard->isPaused())->toBeTrue()
        ->and($this->guard->allows(EmailMessage::CATEGORY_TRANSACTIONAL))->toBeTrue()
        ->and($this->guard->allows(EmailMessage::CATEGORY_OPERATIONAL))->toBeTrue()
        ->and($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeFalse()
        ->and($this->guard->allows(EmailMessage::CATEGORY_LIFECYCLE))->toBeFalse();
});

it('excludes suppressed and shadow rows from the denominator', function () {
    // Otherwise a healthy suppression list dilutes the rate and the breaker
    // gets quieter the more mail we correctly decline to send.
    EmailMessage::factory()->count(90)->create(['status' => EmailMessage::STATUS_SUPPRESSED]);
    ledgerWindow(20, bounced: 4);

    $snapshot = $this->guard->snapshot();

    expect($snapshot['attempted'])->toBe(20)
        ->and($snapshot['bounce_rate'])->toBe(20.0);
});

it('ignores messages older than the window', function () {
    config()->set('email.deliverability.window_days', 7);

    EmailMessage::factory()->count(50)->create([
        'status' => EmailMessage::STATUS_BOUNCED,
        'created_at' => now()->subDays(30),
    ]);
    ledgerWindow(20, bounced: 0);

    $snapshot = $this->guard->snapshot();

    expect($snapshot['attempted'])->toBe(20)
        ->and($snapshot['bounce_rate'])->toBe(0.0);
});

it('keeps the original paused_at when it is evaluated again', function () {
    ledgerWindow(100, bounced: 30);
    $first = $this->guard->evaluate();

    $this->travel(10)->minutes();
    $second = $this->guard->evaluate();

    expect($second['tripped'])->toBeFalse()
        ->and($second['state']['paused_at'])->toBe($first['state']['paused_at']);
});

it('resumes and starts sending again', function () {
    ledgerWindow(100, bounced: 30);
    $this->guard->evaluate();
    expect($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeFalse();

    $this->guard->resume();

    expect($this->guard->isPaused())->toBeFalse()
        ->and($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeTrue()
        ->and(Setting::get(SettingsKey::EMAIL_DELIVERABILITY_PAUSE))->toBeNull();
});

it('lets a resumed system trip again on the next evaluation', function () {
    // Resume deliberately does not re-check the rates. The consequence has to
    // be that the scheduler puts it straight back if the problem is real.
    ledgerWindow(100, bounced: 30);
    $this->guard->evaluate();
    $this->guard->resume();

    expect($this->guard->evaluate()['tripped'])->toBeTrue();
});

it('does nothing at all when the guard is disabled', function () {
    config()->set('email.deliverability.enabled', false);
    ledgerWindow(100, bounced: 90);

    $result = $this->guard->evaluate();

    expect($result['tripped'])->toBeFalse()
        ->and($this->guard->isPaused())->toBeFalse()
        ->and($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeTrue();
});

it('caches the verdict for the send path', function () {
    config()->set('email.deliverability.cache_seconds', 60);
    Cache::flush();

    expect($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeTrue();

    // Written behind the guard's back, so only a cache miss would see it.
    Setting::set(SettingsKey::EMAIL_DELIVERABILITY_PAUSE, ['reason' => 'manual']);

    expect($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeTrue();

    // Going through the guard invalidates it, which is what every real caller
    // does.
    $this->guard->pause(EmailDeliverabilityGuard::REASON_MANUAL);

    expect($this->guard->allows(EmailMessage::CATEGORY_MARKETING))->toBeFalse();
});

it('records who paused it by hand', function () {
    $admin = User::factory()->create();

    $state = $this->guard->pause(EmailDeliverabilityGuard::REASON_MANUAL, [], $admin);

    expect($state['paused_by'])->toBe($admin->id)
        ->and($state['reason'])->toBe(EmailDeliverabilityGuard::REASON_MANUAL);
});

it('holds a broadcast without consuming its recipients', function () {
    Mail::fake();

    $template = EmailTemplate::factory()->create([
        'key' => 'broadcast.paused-check',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
    User::factory()->count(3)->create();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.paused-check',
        'audience_filter' => ['all' => []],
    ]);

    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($broadcast);

    // Paused *before* it goes live, because `start()` drains its first batch
    // immediately. Pausing afterwards would assert against an already-sent
    // campaign and pass for the wrong reason.
    $this->guard->pause(EmailDeliverabilityGuard::REASON_BOUNCE_RATE);

    $dispatcher->start($broadcast->fresh());
    $result = $dispatcher->drain($broadcast->fresh());

    // The whole point: the campaign is exactly where it was, not a list of
    // three people marked failed.
    expect(array_sum($result))->toBe(0)
        ->and($broadcast->fresh()->pendingCount())->toBe(3);

    Mail::assertNothingSent();
});

it('resumes a held broadcast where it left off', function () {
    $this->useBroadcastTransport();

    EmailTemplate::factory()->create([
        'key' => 'broadcast.resume-check',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
    User::factory()->count(2)->create();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.resume-check',
        'audience_filter' => ['all' => []],
    ]);

    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($broadcast);
    $this->guard->pause(EmailDeliverabilityGuard::REASON_BOUNCE_RATE);
    $dispatcher->start($broadcast->fresh());

    // Nothing went out while it was held, so the resume below is what actually
    // sends — otherwise this would pass on the strength of `start()` alone.
    expect($broadcast->fresh()->pendingCount())->toBe(2);

    $this->guard->resume();
    $dispatcher->drain($broadcast->fresh());

    expect($broadcast->fresh()->pendingCount())->toBe(0);
});

it('defers an automation run instead of failing it', function () {
    Mail::fake();

    $user = User::factory()->create();

    EmailTemplate::factory()->create([
        'key' => 'lifecycle.held-step',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = EmailAutomation::factory()->create([
        'key' => 'test.held-journey',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'trigger_event' => 'user.registered',
    ]);
    $automation->steps()->create([
        'position' => 1,
        'type' => 'send',
        'template_key' => 'lifecycle.held-step',
    ]);

    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 1,
        'next_run_at' => now()->subMinute(),
    ]);

    $this->guard->pause(EmailDeliverabilityGuard::REASON_COMPLAINT_RATE);

    app(EmailAutomationEngine::class)->tick();

    $run->refresh();

    // Still enrolled, still at step one, due again shortly. Somebody in a
    // legitimate journey must not be dropped out of it because our reputation
    // dipped.
    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($run->current_position)->toBe(1)
        ->and($run->next_run_at->isAfter(now()))->toBeTrue();

    Mail::assertNothingSent();
});

it('lets a test send through while the breaker is tripped', function () {
    $this->useBroadcastTransport();

    EmailTemplate::factory()->create([
        'key' => 'broadcast.seed-check',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.seed-check',
        'audience_filter' => ['all' => []],
    ]);

    $this->guard->pause(EmailDeliverabilityGuard::REASON_BOUNCE_RATE);

    $sent = app(EmailBroadcastDispatcher::class)
        ->sendTest($broadcast, 'operator@formy.co.il');

    expect($sent)->toBeTrue();
});
