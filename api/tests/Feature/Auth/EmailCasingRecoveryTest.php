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

it('still rejects an address that genuinely has no account', function () {
    $this->postJson('/email/resend', ['email' => 'nobody@example.com'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('email');
});
