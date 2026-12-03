<?php

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Mail;
use App\Mail\UserInvitationEmail;

beforeEach(function () {
    $this->user = $this->actingAsProUser();
    $this->workspace = Workspace::factory()->create();
    $this->workspace->users()->attach($this->user, ['role' => 'admin']);
});

it('can list users in a workspace', function () {

    $this->getJson(route('open.workspaces.users.index', ['workspace' => $this->workspace]))
        ->assertSuccessful()
        ->assertJsonCount(1);
});

it('lets non-administrators read members but not manage invitations', function (string $role) {
    Mail::fake();
    $this->workspace->users()->updateExistingPivot($this->user->id, ['role' => $role]);

    $this->getJson(route('open.workspaces.users.index', ['workspace' => $this->workspace]))
        ->assertSuccessful()
        ->assertJsonCount(1)
        ->assertJsonPath('0.pivot.role', $role);

    $this->getJson(route('open.workspaces.invites.index', ['workspace' => $this->workspace]))
        ->assertForbidden();

    $this->postJson(route('open.workspaces.users.add', ['workspace' => $this->workspace]), [
        'email' => 'not-invited@example.test',
        'role' => 'user',
    ])->assertForbidden();

    Mail::assertNothingSent();
    Mail::assertNothingQueued();
})->with(['user', 'readonly']);

it('can add a user to a workspace', function (string $locale, string $message) {
    $this->app->setLocale($locale);
    $newUser = User::factory()->create(['email' => 'newuser@example.com']);
    $this->postJson(route('open.workspaces.users.add', ['workspace' => $this->workspace]), [
        'email' => $newUser->email,
        'role' => 'user',
    ])
        ->assertSuccessful()
        ->assertJson([
            'message' => $message
        ]);

    expect($this->workspace->users()->count())->toBe(2);
})->with([
    'English' => ['en', 'User has been successfully added to workspace.'],
    'Hebrew' => ['he', 'החבר נוסף בהצלחה לסביבת העבודה.'],
]);

it('can send an invitation email to a non-existing user', function (string $locale, string $message) {
    $this->app->setLocale($locale);
    Mail::fake();

    $this->postJson(route('open.workspaces.users.add', ['workspace' => $this->workspace]), [
        'email' => 'nonexisting@example.com',
        'role' => 'user',
    ])
        ->assertSuccessful()
        ->assertJson([
            'message' => $message
        ]);

    Mail::assertQueued(UserInvitationEmail::class);
})->with([
    'English' => ['en', 'Registration invitation email sent to user.'],
    'Hebrew' => ['he', 'ההזמנה להצטרפות לסביבת העבודה נשלחה במייל.'],
]);

it('can update user role in a workspace', function (string $locale, string $message) {
    $this->app->setLocale($locale);
    $existingUser = User::factory()->create();
    $this->workspace->users()->attach($existingUser, ['role' => 'user']);

    $this->putJson(route('open.workspaces.users.update-role', [
        'workspace' => $this->workspace,
        'user' => $existingUser
    ]), [
        'role' => 'admin',
    ])
        ->assertSuccessful()
        ->assertJson([
            'message' => $message
        ]);
})->with([
    'English' => ['en', 'User role changed successfully.'],
    'Hebrew' => ['he', 'תפקיד החבר עודכן בהצלחה.'],
]);

it('returns 404 when updating role for a user outside the workspace', function () {
    $outsideUser = User::factory()->create();

    $this->putJson(route('open.workspaces.users.update-role', [
        'workspace' => $this->workspace,
        'user' => $outsideUser
    ]), [
        'role' => 'admin',
    ])->assertStatus(404);

    expect($this->workspace->users()->whereKey($outsideUser->id)->exists())->toBeFalse();
});

it('can remove a user from a workspace', function (string $locale, string $message) {
    $this->app->setLocale($locale);
    $existingUser = User::factory()->create();
    $this->workspace->users()->attach($existingUser);

    $this->deleteJson(route('open.workspaces.users.remove', [
        'workspace' => $this->workspace,
        'user' => $existingUser
    ]))
        ->assertSuccessful()
        ->assertJson([
            'message' => $message
        ]);

    expect($this->workspace->users()->count())->toBe(1);
})->with([
    'English' => ['en', 'User removed from workspace successfully.'],
    'Hebrew' => ['he', 'החבר הוסר בהצלחה מסביבת העבודה.'],
]);

it('returns 404 when removing a user outside the workspace', function () {
    $outsideUser = User::factory()->create();

    $this->deleteJson(route('open.workspaces.users.remove', [
        'workspace' => $this->workspace,
        'user' => $outsideUser
    ]))->assertStatus(404);

    expect($this->workspace->users()->whereKey($outsideUser->id)->exists())->toBeFalse();
});

it('can leave a workspace', function () {
    $this->postJson(route('open.workspaces.leave', ['workspace' => $this->workspace]))
        ->assertSuccessful()
        ->assertJson([
            'message' => 'You have left the workspace successfully.'
        ]);

    expect($this->workspace->users()->count())->toBe(0);
});

it('enforces appsumo license member limits when inviting users', function (string $locale, string $message) {
    $this->app->setLocale($locale);
    $licensedOwner = $this->createAppSumoLicensedUser(1);
    $this->actingAs($licensedOwner);
    $workspace = Workspace::factory()->create();
    $workspace->users()->attach($licensedOwner, ['role' => 'admin']);
    $workspace->load('users');
    $workspace->flush();

    $newUser = User::factory()->create(['email' => 'licensed-limit@example.com']);

    $this->postJson(route('open.workspaces.users.add', ['workspace' => $workspace]), [
        'email' => $newUser->email,
        'role' => 'user',
    ])
        ->assertStatus(403)
        ->assertJson([
            'message' => $message,
        ]);

    expect($workspace->fresh()->users()->count())->toBe(1);
})->with([
    'English' => ['en', 'You have reached the maximum number of users allowed with your license.'],
    'Hebrew' => ['he', 'הגעת למספר החברים המרבי המותר ברישיון שלך.'],
]);

it('uses member terminology throughout Hebrew workspace membership messages', function () {
    $messages = trans('messages.workspace_user', [], 'he');

    expect($messages)->toBeArray();
    expect($messages)->not->toBeEmpty();
    foreach ($messages as $message) {
        expect($message)->not->toContain('משתמש');
    }
});

describe('adding an existing user by email', function () {
    it('joins an existing user straight away when their email is verified', function () {
        $existing = User::factory()->create([
            'email' => 'colleague@example.com',
            'email_verified_at' => now(),
        ]);

        $this->postJson(route('open.workspaces.users.add', ['workspace' => $this->workspace]), [
            'email' => 'colleague@example.com',
            'role' => 'user',
        ])->assertSuccessful();

        expect($this->workspace->fresh()->users->contains($existing->id))->toBeTrue();
    });

    it('invites rather than joins when the account has never verified that email', function () {
        Mail::fake();

        // An attacker can point their own account at any address; only clicking
        // the mailed token proves they hold it. Until then a matching user row
        // must not be treated as proof of ownership.
        $unverified = User::factory()->create([
            'email' => 'newhire@victimcorp.com',
            'email_verified_at' => null,
        ]);

        $this->postJson(route('open.workspaces.users.add', ['workspace' => $this->workspace]), [
            'email' => 'newhire@victimcorp.com',
            'role' => 'admin',
        ])->assertSuccessful();

        expect($this->workspace->fresh()->users->contains($unverified->id))->toBeFalse();

        $this->assertDatabaseHas('user_invites', [
            'email' => 'newhire@victimcorp.com',
            'workspace_id' => $this->workspace->id,
        ]);

        Mail::assertQueued(UserInvitationEmail::class);
    });
});

it('refuses to add a member or send an invite for an account that never verified its email', function () {
    Mail::fake();
    // FORMY-SEC-1b: whoever an unverified account lets in would keep reading the
    // workspace after the address's owner claims the account.
    $this->user->forceFill(['email_verified_at' => null])->save();
    $this->actingAs($this->user->fresh());
    $colleague = User::factory()->create(['email' => 'colleague@example.com']);

    foreach (['colleague@example.com', 'not-registered@example.com'] as $email) {
        $this->postJson(route('open.workspaces.users.add', ['workspace' => $this->workspace]), [
            'email' => $email,
            'role' => 'admin',
        ])->assertForbidden()
            ->assertJsonPath('type', 'email_verification_required')
            ->assertJsonPath('code', 'invite_members')
            ->assertJsonPath('message', trans('messages.email_verification.invite_members'));
    }

    expect($this->workspace->fresh()->users->contains($colleague->id))->toBeFalse();
    $this->assertDatabaseMissing('user_invites', ['workspace_id' => $this->workspace->id]);
    Mail::assertNothingQueued();

    // The policy refuses it too, for any caller that skips the controller's gate.
    expect(Gate::forUser($this->user->fresh())->inspect('inviteUser', $this->workspace)->message())
        ->toBe(trans('messages.email_verification.invite_members'));
});
