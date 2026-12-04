<?php

use App\Mail\UserInvitationEmail;
use App\Models\UserInvite;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    Mail::fake();
});

it('returns invitation expiry as a UTC instant on creation listing and renewal', function () {
    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-09-01 22:30:45', 'UTC'));
    $admin = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($admin);

    $inviteId = $this->postJson(route('open.workspaces.users.add', $workspace), [
        'email' => 'timestamp-invite@example.com',
        'role' => 'user',
    ])->assertSuccessful()
        ->assertJsonPath('invite.valid_until', '2026-09-08T22:30:45.000000Z')
        ->json('invite.id');

    $this->getJson(route('open.workspaces.invites.index', $workspace))
        ->assertSuccessful()
        ->assertJsonPath('0.valid_until', '2026-09-08T22:30:45.000000Z');

    $invite = UserInvite::findOrFail($inviteId);
    expect($invite->hasExpired())->toBeFalse();

    $this->travel(8)->days();
    expect($invite->fresh()->hasExpired())->toBeTrue();

    $invite->renew();
    expect($invite->fresh()->toArray()['valid_until'])->toBe('2026-09-16T22:30:45.000000Z')
        ->and($invite->fresh()->hasExpired())->toBeFalse();
});

describe('invite listing authorization', function () {
    it('allows admins to list invites', function () {
        $admin = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertSuccessful();
    });

    it('denies non-admin users from listing invites', function () {
        $admin = $this->createProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        $member = $this->createUser();
        $workspace->users()->attach($member, ['role' => 'user']);
        $this->actingAsUser($member);

        $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertForbidden();
    });

    it('denies readonly users from listing invites', function () {
        $admin = $this->createProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        $readonlyUser = $this->createUser();
        $workspace->users()->attach($readonlyUser, ['role' => 'readonly']);
        $this->actingAsUser($readonlyUser);

        $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertForbidden();
    });

    it('allows admin tokens with the workspaces-write ability', function () {
        $admin = $this->createProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        Sanctum::actingAs($admin, ['workspaces-write']);

        $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertSuccessful();
    });

    it('denies admin tokens without the workspaces-write ability', function () {
        $admin = $this->createProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        Sanctum::actingAs($admin, ['workspace-users-read']);

        $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertForbidden();
    });

    it('denies non-admin tokens even with the workspaces-write ability', function () {
        $admin = $this->createProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        $member = $this->createUser();
        $workspace->users()->attach($member, ['role' => 'user']);
        Sanctum::actingAs($member, ['workspaces-write']);

        $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertForbidden();
    });
});

describe('invite token redaction', function () {
    it('does not expose tokens in invite listings', function () {
        $admin = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        $response = $this->getJson(route('open.workspaces.invites.index', $workspace))
            ->assertSuccessful();

        $invites = $response->json();
        expect($invites)->toHaveCount(1);
        expect($invites[0])->toHaveKeys(['id', 'email', 'status']);
        expect($invites[0])->not->toHaveKey('token');
    });

    it('does not expose tokens when creating invites', function () {
        $admin = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($admin);

        $response = $this->postJson(route('open.workspaces.users.add', $workspace), [
            'email' => 'newinvite@example.com',
            'role' => 'user',
        ])->assertSuccessful();

        $data = $response->json();
        if (isset($data['invite'])) {
            expect($data['invite'])->not->toHaveKey('token');
        }
    });

    it('continues storing tokens for registration links', function () {
        $admin = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($admin);
        UserInvite::inviteUser('test@example.com', 'user', $workspace);

        $invite = UserInvite::latest()->first();
        expect($invite->token)->not->toBeNull();
        expect(strlen($invite->token))->toBe(100);
    });
});

it('resends pending invites', function () {
    $admin = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($admin);
    $invite = UserInvite::inviteUser('test@example.com', 'user', $workspace);
    $originalToken = $invite->token;
    Mail::fake();

    $this->postJson(route('open.workspaces.invites.resend', [
        'workspace' => $workspace,
        'inviteId' => $invite->id,
    ]))->assertSuccessful();

    Mail::assertQueued(UserInvitationEmail::class, function (UserInvitationEmail $mail) use ($invite) {
        return $mail->invite->is($invite);
    });

    $invite->refresh();
    expect($invite->token)->not->toBe($originalToken);
    expect($invite->hasExpired())->toBeFalse();
});

it('renews expired pending invites before resending', function () {
    $admin = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($admin);
    $invite = UserInvite::inviteUser(
        'expired@example.com',
        'user',
        $workspace,
        now()->subDay()
    );
    $originalToken = $invite->token;
    Mail::fake();

    $this->postJson(route('open.workspaces.invites.resend', [
        'workspace' => $workspace,
        'inviteId' => $invite->id,
    ]))->assertSuccessful();

    $invite->refresh();
    expect($invite->token)->not->toBe($originalToken);
    expect($invite->hasExpired())->toBeFalse();
    Mail::assertQueued(UserInvitationEmail::class);
});
