<?php

use App\Models\User;
use App\Notifications\VerifyEmail;
use Illuminate\Support\Facades\Notification;

/**
 * Changing the address on an account is the last move in a takeover: whoever
 * reaches an open session -- a shared laptop, a stolen token, a tab left open at
 * a co-working desk -- points the account at their own inbox and then uses
 * "forgot password" to lock the real owner out permanently. Nothing in the app
 * asked them to prove anything first.
 *
 * So the change now costs the current password. The interesting part is the
 * accounts that do not have one.
 */

it('refuses to move the address without the current password', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);

    $this->actingAs($user)
        ->patchJson('/settings/profile', [
            'name' => 'Owner',
            'email' => 'attacker@example.com',
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors('current_password');

    expect($user->fresh()->email)->toBe('owner@example.com');
});

it('refuses to move the address when the password is wrong', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);

    $this->actingAs($user)
        ->patchJson('/settings/profile', [
            'name' => 'Owner',
            'email' => 'attacker@example.com',
            'current_password' => 'not-the-password',
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors('current_password');

    expect($user->fresh()->email)->toBe('owner@example.com');
});

it('moves the address once the password is proven', function () {
    Notification::fake();

    $user = User::factory()->create(['email' => 'owner@example.com']);

    $this->actingAs($user)
        ->patchJson('/settings/profile', [
            'name' => 'Owner',
            'email' => 'new-address@example.com',
            'current_password' => 'Abcd@1234',
        ])
        ->assertSuccessful();

    expect($user->fresh()->email)->toBe('new-address@example.com');
    Notification::assertSentTo($user->fresh(), VerifyEmail::class);
});

it('does not ask for a password just to change the name', function () {
    $user = User::factory()->create([
        'name' => 'Old Name',
        'email' => 'owner@example.com',
    ]);

    $this->actingAs($user)
        ->patchJson('/settings/profile', [
            'name' => 'New Name',
            'email' => 'owner@example.com',
        ])
        ->assertSuccessful();

    expect($user->fresh()->name)->toBe('New Name');
});

it('treats a re-typed address in different casing as no change at all', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);

    $this->actingAs($user)
        ->patchJson('/settings/profile', [
            'name' => 'Owner',
            'email' => '  OWNER@Example.com ',
        ])
        ->assertSuccessful();

    expect($user->fresh()->email)->toBe('owner@example.com');
});

it('stops someone guessing the password through the email field', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);

    $this->actingAs($user);

    for ($i = 0; $i < 5; $i++) {
        $this->patchJson('/settings/profile', [
            'name' => 'Owner',
            'email' => 'attacker@example.com',
            'current_password' => "guess-{$i}",
        ])->assertStatus(422);
    }

    // Even the right password no longer works until the hour is out.
    $this->patchJson('/settings/profile', [
        'name' => 'Owner',
        'email' => 'attacker@example.com',
        'current_password' => 'Abcd@1234',
    ])->assertStatus(429);

    expect($user->fresh()->email)->toBe('owner@example.com');
});

it('forgets the wrong guesses once the change succeeds', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);

    $this->actingAs($user);

    $this->patchJson('/settings/profile', [
        'name' => 'Owner',
        'email' => 'first@example.com',
        'current_password' => 'wrong',
    ])->assertStatus(422);

    $this->patchJson('/settings/profile', [
        'name' => 'Owner',
        'email' => 'first@example.com',
        'current_password' => 'Abcd@1234',
    ])->assertSuccessful();

    // The counter was cleared, so a later slip does not start from four.
    for ($i = 0; $i < 4; $i++) {
        $this->patchJson('/settings/profile', [
            'name' => 'Owner',
            'email' => 'second@example.com',
            'current_password' => 'wrong',
        ])->assertStatus(422);
    }
});

describe('an account that signed up with Google', function () {
    it('is told to set a password rather than being silently blocked', function () {
        $user = User::factory()->create([
            'email' => 'google-user@example.com',
            'password' => null,
        ]);

        $response = $this->actingAs($user)
            ->patchJson('/settings/profile', [
                'name' => 'Google User',
                'email' => 'new@example.com',
            ]);

        $response->assertStatus(422)->assertJsonValidationErrors('email');

        expect($response->json('errors.email.0'))
            ->toBe(trans('messages.profile.email_requires_password'));
        expect($user->fresh()->email)->toBe('google-user@example.com');
    });

    it('is not asked for a password it does not have', function () {
        $user = User::factory()->create([
            'email' => 'google-user@example.com',
            'password' => null,
        ]);

        $response = $this->actingAs($user)
            ->patchJson('/settings/profile', [
                'name' => 'Google User',
                'email' => 'new@example.com',
            ]);

        // The complaint must be about the account, not a field the user has no
        // way to fill in.
        expect($response->json('errors'))->not->toHaveKey('current_password');
    });

    it('can still change its name', function () {
        $user = User::factory()->create([
            'name' => 'Old',
            'email' => 'google-user@example.com',
            'password' => null,
        ]);

        $this->actingAs($user)
            ->patchJson('/settings/profile', [
                'name' => 'New',
                'email' => 'google-user@example.com',
            ])
            ->assertSuccessful();

        expect($user->fresh()->name)->toBe('New');
    });

    it('regains the ability once it has a password', function () {
        $user = User::factory()->create([
            'email' => 'google-user@example.com',
            'password' => null,
        ]);

        expect($user->canChangeEmail())->toBeFalse();

        $user->forceFill(['password' => bcrypt('Abcd@1234')])->save();

        expect($user->fresh()->canChangeEmail())->toBeTrue();

        $this->actingAs($user->fresh())
            ->patchJson('/settings/profile', [
                'name' => 'Google User',
                'email' => 'new@example.com',
                'current_password' => 'Abcd@1234',
            ])
            ->assertSuccessful();
    });
});

it('tells the settings screen whether the address can be changed at all', function () {
    $withPassword = User::factory()->create();
    $withoutPassword = User::factory()->create(['password' => null]);

    $this->actingAs($withPassword)
        ->getJson('/user')
        ->assertSuccessful()
        ->assertJson(['can_change_email' => true]);

    $this->actingAs($withoutPassword)
        ->getJson('/user')
        ->assertSuccessful()
        ->assertJson(['can_change_email' => false]);
});
