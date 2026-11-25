<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use App\Notifications\VerifyEmail;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Notification;

function verificationEmailUsers(): array
{
    Config::set('opnform.moderator_emails', ['moderator@example.test']);

    return [
        User::factory()->create(['email' => 'moderator@example.test']),
        User::factory()->create(['email_verified_at' => null]),
    ];
}

it('allows a moderator to resend verification email to an unverified user', function () {
    Notification::fake();
    [$moderator, $user] = verificationEmailUsers();
    $verificationUrl = null;

    $this->actingAs($moderator)
        ->postJson('/moderator/send-verification-email', [
            'user_id' => $user->id,
        ])
        ->assertSuccessful();

    Notification::assertSentTo(
        $user,
        VerifyEmail::class,
        function (VerifyEmail $notification) use ($user, &$verificationUrl) {
            $verificationUrl = $notification->toMail($user)->actionUrl;

            return true;
        }
    );

    $this->postJson($verificationUrl)->assertSuccessful();

    expect($user->fresh()->hasVerifiedEmail())->toBeTrue();
});

it('does not send verification email to a verified user', function () {
    Notification::fake();
    [$moderator, $user] = verificationEmailUsers();
    $user->markEmailAsVerified();

    $this->actingAs($moderator)
        ->postJson('/moderator/send-verification-email', [
            'user_id' => $user->id,
        ])
        ->assertUnprocessable();

    Notification::assertNothingSent();
});

it('does not allow a non-moderator to resend verification email', function () {
    Notification::fake();
    $user = User::factory()->create(['email_verified_at' => null]);

    $this->actingAs(User::factory()->create())
        ->postJson('/moderator/send-verification-email', [
            'user_id' => $user->id,
        ])
        ->assertForbidden();

    Notification::assertNothingSent();
});
