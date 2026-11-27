<?php

use App\Models\User;
use App\Notifications\VerifyEmail;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

it('update profile info', function () {
    $this->actingAs($user = User::factory()->create())
        ->patchJson('/settings/profile', [
            'name' => 'Test User',
            'email' => 'test@test.app',
            'current_password' => 'Abcd@1234',
        ])
        ->assertSuccessful()
        ->assertJsonStructure(['id', 'name', 'email']);

    $this->assertDatabaseHas('users', [
        'id' => $user->id,
        'name' => 'Test User',
        'email' => 'test@test.app',
    ]);
});

it('update password', function () {
    $this->actingAs($user = User::factory()->create())
        ->patchJson('/settings/password', [
            'current_password' => 'Abcd@1234',
            'password' => 'Abcd@1234_updated',
            'password_confirmation' => 'Abcd@1234_updated',
        ])
        ->assertSuccessful();

    $this->assertTrue(Hash::check('Abcd@1234_updated', $user->password));
});

describe('email change re-verification', function () {
    it('drops verified status and re-sends verification when the email changes', function () {
        Notification::fake();

        $user = User::factory()->create([
            'email' => 'owner@example.com',
            'email_verified_at' => now(),
        ]);

        $this->actingAs($user)
            ->patchJson('/settings/profile', [
                'name' => 'Test User',
                'email' => 'someone-elses@victimcorp.com',
                'current_password' => 'Abcd@1234',
            ])
            ->assertSuccessful();

        // Verified status must not follow the account onto an address the user
        // has not proven they control -- that is what turned an email change
        // into workspace access elsewhere in the app.
        expect($user->fresh()->email_verified_at)->toBeNull();

        Notification::assertSentTo($user->fresh(), VerifyEmail::class);
    });

    it('keeps verified status when the email is unchanged', function () {
        Notification::fake();

        $verifiedAt = now()->subDay();
        $user = User::factory()->create([
            'email' => 'owner@example.com',
            'email_verified_at' => $verifiedAt,
        ]);

        $this->actingAs($user)
            ->patchJson('/settings/profile', [
                'name' => 'Renamed Only',
                'email' => 'OWNER@example.com', // same address, different case
            ])
            ->assertSuccessful();

        expect($user->fresh()->email_verified_at)->not->toBeNull();

        Notification::assertNothingSent();
    });
});
