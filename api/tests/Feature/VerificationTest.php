<?php

use App\Models\User;
use App\Models\EmailVerificationEvent;
use App\Service\Auth\EmailVerificationService;
use App\Service\Auth\EmailVerificationTelemetry;
use Illuminate\Auth\Events\Verified;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

it('can verify email', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $url = URL::temporarySignedRoute('verification.verify', now()->addMinutes(60), ['user' => $user->id, 'hash' => sha1($user->email)]);

    Event::fake();

    $this->postJson($url)
        ->assertSuccessful()
        ->assertJsonFragment(['status' => 'Your email has been verified!']);

    Event::assertDispatched(Verified::class, function (Verified $e) use ($user) {
        return $e->user->is($user);
    });
});

it('does not count normal api traffic against email verification', function () {
    $this->withMiddleware(ThrottleRequests::class);

    $user = User::factory()->create(['email_verified_at' => null]);

    for ($requestNumber = 0; $requestNumber < 6; $requestNumber++) {
        $this->getJson('/content/feature-flags')->assertSuccessful();
    }

    $url = URL::temporarySignedRoute('verification.verify', now()->addMinutes(60), ['user' => $user->id, 'hash' => sha1($user->email)]);

    $this->postJson($url)
        ->assertSuccessful()
        ->assertJsonFragment(['status' => 'Your email has been verified!']);
});

it('does not count verification page opens against the verification attempt', function () {
    $this->withMiddleware(ThrottleRequests::class);

    $user = User::factory()->create(['email_verified_at' => null]);
    $attemptId = (string) Str::uuid();
    app(EmailVerificationTelemetry::class)->record(
        $user,
        $attemptId,
        EmailVerificationEvent::REQUESTED,
        'registration',
        1,
    );
    $url = URL::temporarySignedRoute(
        'verification.verify',
        now()->addHours(24),
        ['user' => $user->id, 'attempt' => $attemptId, 'hash' => sha1($user->email)],
        false,
    );

    for ($requestNumber = 0; $requestNumber < 6; $requestNumber++) {
        $this->getJson($url)->assertNoContent();
    }

    $this->postJson($url)
        ->assertSuccessful()
        ->assertJsonFragment(['status' => 'Your email has been verified!']);
});

it('treats an already verified signed link as a successful retry', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $url = URL::temporarySignedRoute('verification.verify', now()->addMinutes(60), ['user' => $user->id, 'hash' => sha1($user->email)]);

    Event::fake();

    $this->getJson($url)->assertNoContent();

    expect($user->fresh()->email_verified_at)->toBeNull();

    $this->postJson($url)->assertSuccessful();
    $this->postJson($url)
        ->assertSuccessful()
        ->assertJsonFragment(['status' => 'The email is already verified.']);

    Event::assertDispatchedTimes(Verified::class, 1);
});

it('atomically verifies stale user instances only once', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $firstInstance = User::query()->findOrFail($user->id);
    $secondInstance = User::query()->findOrFail($user->id);
    $verification = app(EmailVerificationService::class);

    Event::fake([Verified::class]);

    expect($verification->verify($firstInstance, $firstInstance->email))->toBeTrue()
        ->and($verification->verify($secondInstance, $secondInstance->email))->toBeFalse()
        ->and($secondInstance->hasVerifiedEmail())->toBeTrue();

    Event::assertDispatchedTimes(Verified::class, 1);
});

it('records a signed-link page open and successful verification', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $attemptId = (string) Str::uuid();
    app(EmailVerificationTelemetry::class)->record(
        $user,
        $attemptId,
        EmailVerificationEvent::REQUESTED,
        'registration',
        1,
    );
    $url = URL::temporarySignedRoute(
        'verification.verify',
        now()->addHours(24),
        ['user' => $user->id, 'attempt' => $attemptId, 'hash' => sha1($user->email)],
    );

    $this->getJson($url)->assertNoContent();
    expect($user->fresh()->email_verified_at)->toBeNull();

    $this->postJson($url)->assertSuccessful();

    expect(EmailVerificationEvent::query()
        ->whereBelongsTo($user)
        ->where('event_type', EmailVerificationEvent::PAGE_OPENED)
        ->exists())->toBeTrue()
        ->and(EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('event_type', EmailVerificationEvent::VERIFICATION_SUCCEEDED)
            ->exists())->toBeTrue();
});

it('records an invalid signed-link failure without verifying the user', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $attemptId = (string) Str::uuid();
    app(EmailVerificationTelemetry::class)->record(
        $user,
        $attemptId,
        EmailVerificationEvent::REQUESTED,
        'registration',
        1,
    );
    $url = URL::temporarySignedRoute(
        'verification.verify',
        now()->addHours(24),
        ['user' => $user->id, 'attempt' => $attemptId, 'hash' => sha1($user->email)],
    );
    $url = preg_replace('/signature=./', 'signature=x', $url);

    $this->getJson($url)->assertStatus(400);
    $this->postJson($url)->assertStatus(400);

    expect($user->fresh()->email_verified_at)->toBeNull()
        ->and(EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('event_type', EmailVerificationEvent::VERIFICATION_FAILED)
            ->where('metadata->reason', 'invalid_or_expired_signature')
            ->exists())->toBeTrue();
});

it('rejects a verification link after the account switches to another email', function () {
    $user = User::factory()->create([
        'email' => 'real-owner@example.com',
        'email_verified_at' => null,
    ]);
    $attemptId = (string) Str::uuid();
    app(EmailVerificationTelemetry::class)->record(
        $user,
        $attemptId,
        EmailVerificationEvent::REQUESTED,
        'registration',
        1,
    );

    // Link is minted for the address the user genuinely holds.
    $url = URL::temporarySignedRoute(
        'verification.verify',
        now()->addHours(24),
        ['user' => $user->id, 'attempt' => $attemptId, 'hash' => sha1($user->email)],
    );

    // ...then the account is pointed at an address they do not hold.
    $user->forceFill(['email' => 'someone-else@victimcorp.com'])->save();

    $this->postJson($url)->assertStatus(400);

    expect($user->fresh()->email_verified_at)->toBeNull()
        ->and(EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('event_type', EmailVerificationEvent::VERIFICATION_FAILED)
            ->where('metadata->reason', 'email_hash_mismatch')
            ->exists())->toBeTrue();
});

it('rejects a signed verification link that carries no bound email hash', function () {
    $user = User::factory()->create(['email_verified_at' => null]);

    $url = URL::temporarySignedRoute(
        'verification.verify',
        now()->addHours(24),
        ['user' => $user->id],
    );

    $this->postJson($url)->assertStatus(400);

    expect($user->fresh()->email_verified_at)->toBeNull();
});
