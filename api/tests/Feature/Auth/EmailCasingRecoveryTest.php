<?php

use App\Models\User;
use App\Notifications\ResetPassword;
use App\Notifications\VerifyEmail;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;

/**
 * Emails are persisted lowercased, and Postgres compares case-sensitively.
 * Every place that looks a user up by a submitted address therefore has to
 * normalize first, or someone who capitalizes anything — which mobile keyboards
 * do to the first character by default — is told their account does not exist.
 *
 * LoginController already normalized; these cover the three paths that did not,
 * all of which are exactly the paths a stuck user reaches for.
 */

it('resends verification when the address is retyped with different casing', function () {
    Notification::fake();

    $user = User::factory()->create([
        'email' => 'amit12kala@gmail.com',
        'email_verified_at' => null,
    ]);

    $this->postJson('/email/resend', [
        'email' => 'Amit12Kala@Gmail.com',
        'source' => 'welcome',
    ])->assertSuccessful();

    Notification::assertSentTo($user, VerifyEmail::class);
});

it('sends a password reset link when the address is retyped with different casing', function () {
    Notification::fake();

    $user = User::factory()->create(['email' => 'itaistreet@gmail.com']);

    $this->postJson('/password/email', ['email' => 'ItaiStreet@Gmail.com'])
        ->assertSuccessful();

    Notification::assertSentTo($user, ResetPassword::class);
});

it('accepts a differently cased address when redeeming a reset token', function () {
    $user = User::factory()->create(['email' => 'mixed.case@example.com']);

    $this->postJson('/password/reset', [
        'token' => Password::createToken($user),
        'email' => 'Mixed.Case@Example.com',
        'password' => 'new-password123',
        'password_confirmation' => 'new-password123',
    ])->assertSuccessful();

    expect(Hash::check('new-password123', $user->fresh()->password))->toBeTrue();
});

it('answers an unknown, a verified and an unverified address alike', function () {
    Notification::fake();

    $verified = User::factory()->create(['email' => 'verified@example.com', 'email_verified_at' => now()]);
    $pending = User::factory()->create(['email' => 'pending@example.com', 'email_verified_at' => null]);

    $answers = collect(['nobody@example.com', 'verified@example.com', 'pending@example.com'])
        ->map(fn (string $email) => $this->postJson('/email/resend', ['email' => $email])
            ->assertOk()
            ->json());

    expect($answers->unique()->count())->toBe(1);
    Notification::assertSentTo($pending, VerifyEmail::class);
    Notification::assertNotSentTo($verified, VerifyEmail::class);
});

it('sends at most five verification emails an hour to one address', function () {
    Notification::fake();
    \Illuminate\Support\Facades\RateLimiter::clear(\App\Jobs\Auth\SendEmailVerificationLink::addressKey('flood@example.com'));

    $user = User::factory()->create(['email' => 'flood@example.com', 'email_verified_at' => null]);

    // The route allows six a minute per IP; each request comes from a new one.
    foreach (range(1, 7) as $i) {
        $this->withServerVariables(['REMOTE_ADDR' => "203.0.113.{$i}"])
            ->postJson('/email/resend', ['email' => 'flood@example.com'])
            ->assertOk();
    }

    Notification::assertSentToTimes($user, VerifyEmail::class, \App\Jobs\Auth\SendEmailVerificationLink::PER_ADDRESS_PER_HOUR);
});
