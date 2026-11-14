<?php

use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;

/**
 * Email addresses reach the invite tables from several directions -- typed by
 * an admin into the invite form, typed again by the invitee on the register
 * page, prefilled from a link -- while users themselves are always persisted
 * lowercased. Postgres compares strings case-sensitively, so any path that
 * matches an address literally will strand people whose capitalization differs
 * between two of those moments, and the failure surfaces as a flat
 * "invite token invalid" that looks like an expired or forged link.
 */
it('honours an invite when the invitee retypes their address in a different case', function () {
    $workspace = Workspace::factory()->create();
    $invite = UserInvite::inviteUser('Invited.User@Example.com', User::ROLE_USER, $workspace);

    $this->postJson('/register', [
        'name' => 'Invited User',
        'email' => 'invited.user@example.com',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'invite_token' => $invite->token,
    ])->assertSuccessful();

    $user = User::where('email', 'invited.user@example.com')->firstOrFail();

    // Landing in the inviting workspace (rather than a fresh personal one) is
    // the whole point of the invite.
    expect($user->workspaces->pluck('id'))->toContain($workspace->id)
        ->and($invite->fresh()->status)->not->toBe(UserInvite::PENDING_STATUS);
});

it('honours an invite when the inviter typed a different case than the invitee', function () {
    $workspace = Workspace::factory()->create();
    $invite = UserInvite::inviteUser('teammate@example.com', User::ROLE_USER, $workspace);

    $this->postJson('/register', [
        'name' => 'Teammate',
        'email' => 'TeamMate@Example.com',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'invite_token' => $invite->token,
    ])->assertSuccessful();

    // Stored lowercased regardless of how it was typed, so later logins and
    // lookups (which all assume lowercase) can find the row.
    $user = User::where('email', 'teammate@example.com')->firstOrFail();

    expect($user->workspaces->pluck('id'))->toContain($workspace->id);
});

it('still rejects an invite token that does not belong to the address', function () {
    $workspace = Workspace::factory()->create();
    $invite = UserInvite::inviteUser('someone@example.com', User::ROLE_USER, $workspace);

    // Case-insensitive matching must not become "match any address": the token
    // is what proves the invitee controls the mailbox it was sent to.
    $this->postJson('/register', [
        'name' => 'Interloper',
        'email' => 'interloper@example.com',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'invite_token' => $invite->token,
    ])->assertStatus(400);

    expect(User::where('email', 'interloper@example.com')->exists())->toBeFalse()
        ->and($invite->fresh()->status)->toBe(UserInvite::PENDING_STATUS);
});
