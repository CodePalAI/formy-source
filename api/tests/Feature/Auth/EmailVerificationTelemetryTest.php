<?php

use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\Auth\EmailVerificationSender;
use App\Notifications\VerifyEmail;
use Illuminate\Support\Str;

it('records a correlated verification request and provider acceptance', function () {
    config(['mail.default' => 'array']);

    $user = User::factory()->create(['email_verified_at' => null]);

    $user->sendEmailVerificationNotification(EmailVerificationSender::SOURCE_WELCOME);

    $events = EmailVerificationEvent::query()
        ->whereBelongsTo($user)
        ->orderBy('occurred_at')
        ->get();

    expect($events)->toHaveCount(2)
        ->and($events[0]->event_type)->toBe(EmailVerificationEvent::REQUESTED)
        ->and($events[1]->event_type)->toBe(EmailVerificationEvent::SENT)
        ->and($events[0]->attempt_id)->toBe($events[1]->attempt_id)
        ->and($events[0]->source)->toBe(EmailVerificationSender::SOURCE_WELCOME)
        ->and($events[0]->send_count)->toBe(1)
        ->and($events[1]->provider_message_id)->not->toBeNull();
});


it('creates verification links that remain valid for 24 hours', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $notification = new VerifyEmail(
        (string) Str::uuid(),
        EmailVerificationSender::SOURCE_REGISTRATION,
        1,
    );
    $actionUrl = $notification->toMail($user)->actionUrl;
    parse_str((string) parse_url($actionUrl, PHP_URL_QUERY), $query);

    expect((int) $query['expires'] - now()->timestamp)
        ->toBeGreaterThanOrEqual(24 * 60 * 60 - 5)
        ->toBeLessThanOrEqual(24 * 60 * 60 + 5)
        ->and(URL::hasValidSignature(
            Request::create($actionUrl),
            false,
        ))->toBeTrue();
});

it('uses the generated link for an independent page open before verification', function () {
    config(['mail.default' => 'array']);

    $user = User::factory()->create(['email_verified_at' => null]);
    $user->sendEmailVerificationNotification(EmailVerificationSender::SOURCE_REGISTRATION);

    $requested = EmailVerificationEvent::query()
        ->whereBelongsTo($user)
        ->where('event_type', EmailVerificationEvent::REQUESTED)
        ->firstOrFail();
    $actionUrl = (new VerifyEmail(
        $requested->attempt_id,
        $requested->source,
        $requested->send_count,
    ))->toMail($user)->actionUrl;

    $this->getJson($actionUrl)->assertNoContent();
    expect($user->fresh()->email_verified_at)->toBeNull();

    $this->postJson($actionUrl)->assertSuccessful();

    expect($user->fresh()->hasVerifiedEmail())->toBeTrue()
        ->and(EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('event_type', EmailVerificationEvent::PAGE_OPENED)
            ->count())->toBe(1)
        ->and(EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('event_type', EmailVerificationEvent::VERIFICATION_SUCCEEDED)
            ->count())->toBe(1);
});
