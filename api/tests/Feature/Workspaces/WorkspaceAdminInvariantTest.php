<?php

use App\Jobs\Billing\RemoveWorkspaceGuests;
use App\Models\User;
use App\Models\Workspace;

/**
 * Deleting a workspace requires a workspace admin, and a workspace is a hard
 * delete that takes the Morning issuance ledger with it. That gate is only
 * safe if a populated workspace always has at least one admin — otherwise the
 * workspace becomes permanently undeletable and, because every Morning guard
 * asks for the same role, permanently unmanageable.
 *
 * These tests pin the invariant at every point that can remove an admin.
 */
beforeEach(function () {
    $this->admin = $this->actingAsProUser();
    $this->workspace = Workspace::factory()->create();
    $this->workspace->users()->attach($this->admin, ['role' => 'admin']);
});

function invariantMember(Workspace $workspace, string $role = 'user'): User
{
    $member = User::factory()->create();
    $workspace->users()->attach($member, ['role' => $role]);

    return $member;
}

function invariantAdminCount(Workspace $workspace): int
{
    return $workspace->users()->wherePivot('role', 'admin')->count();
}

it('refuses to let the last admin demote themselves', function () {
    invariantMember($this->workspace);

    $this->putJson(route('open.workspaces.users.update-role', [
        'workspace' => $this->workspace,
        'user' => $this->admin,
    ]), ['role' => 'user'])
        ->assertStatus(403)
        // Members.vue surfaces `data.message` verbatim, so the refusal has to
        // explain the way out rather than being a bare 403.
        ->assertJson(['message' => 'A workspace must keep at least one admin. Make another member an admin first.']);

    expect(invariantAdminCount($this->workspace))->toBe(1);
});

it('refuses to let the last admin demote themselves even when alone', function () {
    $this->putJson(route('open.workspaces.users.update-role', [
        'workspace' => $this->workspace,
        'user' => $this->admin,
    ]), ['role' => 'readonly'])->assertStatus(403);

    expect(invariantAdminCount($this->workspace))->toBe(1);
});

it('lets an admin be demoted while another admin remains', function () {
    $second = invariantMember($this->workspace, 'admin');

    $this->putJson(route('open.workspaces.users.update-role', [
        'workspace' => $this->workspace,
        'user' => $second,
    ]), ['role' => 'user'])->assertSuccessful();

    expect(invariantAdminCount($this->workspace))->toBe(1);
});

it('refuses to let the last admin remove themselves while members remain', function () {
    invariantMember($this->workspace);

    $this->deleteJson(route('open.workspaces.users.remove', [
        'workspace' => $this->workspace,
        'user' => $this->admin,
    ]))->assertStatus(403);

    expect($this->workspace->users()->whereKey($this->admin->id)->exists())->toBeTrue();
});

it('refuses to let the last admin leave while members remain', function () {
    invariantMember($this->workspace);

    $this->postJson(route('open.workspaces.leave', ['workspace' => $this->workspace]))
        ->assertStatus(403);

    expect(invariantAdminCount($this->workspace))->toBe(1);
});

it('lets an admin leave while another admin remains', function () {
    invariantMember($this->workspace, 'admin');

    $this->postJson(route('open.workspaces.leave', ['workspace' => $this->workspace]))
        ->assertSuccessful();

    expect(invariantAdminCount($this->workspace))->toBe(1);
});

it('lets a non-admin member leave', function () {
    $member = invariantMember($this->workspace);

    $this->actingAs($member)
        ->postJson(route('open.workspaces.leave', ['workspace' => $this->workspace]))
        ->assertSuccessful();

    expect($this->workspace->users()->count())->toBe(1);
});

it('still lets the only member leave and empty the workspace', function () {
    // Pre-existing behaviour, deliberately preserved: an empty workspace
    // strands nobody, because there is no member left to be locked out.
    $this->postJson(route('open.workspaces.leave', ['workspace' => $this->workspace]))
        ->assertSuccessful();

    expect($this->workspace->users()->count())->toBe(0);
});

it('promotes a remaining member when the last admin deletes their account', function () {
    $member = invariantMember($this->workspace);

    $this->admin->delete();

    expect(invariantAdminCount($this->workspace))->toBe(1)
        ->and($this->workspace->users()->wherePivot('role', 'admin')->first()->id)->toBe($member->id);
});

it('promotes the longest standing member and prefers one who is not readonly', function () {
    $readonly = invariantMember($this->workspace, 'readonly');
    $later = invariantMember($this->workspace);

    $this->admin->delete();

    expect(invariantAdminCount($this->workspace))->toBe(1)
        ->and($this->workspace->users()->wherePivot('role', 'admin')->first()->id)->toBe($later->id)
        ->and($this->workspace->users()->whereKey($readonly->id)->first()->pivot->role)->toBe('readonly');
});

it('leaves the workspace admin attached when a lapsed guest triggers guest removal', function () {
    // A Pro admin would short-circuit the job at its `team_invites` check, so
    // this uses a free admin to reach the detach loop at all.
    $freeAdmin = test()->createUser();
    $workspace = test()->createUserWorkspace($freeAdmin);
    $guest = test()->createUser();
    $otherGuest = test()->createUser();
    $workspace->users()->attach($guest, ['role' => 'user']);
    $workspace->users()->attach($otherGuest, ['role' => 'user']);

    (new RemoveWorkspaceGuests($guest))->handle();

    // The other guest going proves the loop ran rather than returning early.
    expect($workspace->users()->whereKey($otherGuest->id)->exists())->toBeFalse()
        ->and($workspace->users()->whereKey($freeAdmin->id)->exists())->toBeTrue()
        ->and(invariantAdminCount($workspace))->toBe(1);
});

it('leaves a workspace deletable by someone after every membership change', function () {
    $member = invariantMember($this->workspace);
    test()->createUserWorkspace($member);

    // The admin cannot strand the workspace by any available route.
    $this->putJson(route('open.workspaces.users.update-role', [
        'workspace' => $this->workspace,
        'user' => $this->admin,
    ]), ['role' => 'user'])->assertStatus(403);
    $this->postJson(route('open.workspaces.leave', ['workspace' => $this->workspace]))
        ->assertStatus(403);

    // And the account-deletion route, which cannot be refused, hands the keys on.
    $this->admin->delete();

    $this->actingAs($member->fresh())
        ->deleteJson(route('open.workspaces.delete', $this->workspace))
        ->assertSuccessful();
});

it('documents the invariant in the runbook that depends on it', function () {
    // The Morning runbook tells operators a workspace always keeps an admin,
    // and names the refusal message. Both have to still be true.
    $runbook = file_get_contents(base_path('../docs/morning-integration-runbook.md'));

    expect($runbook)->toContain('messages.workspace_user.last_admin_required')
        ->and(trans('messages.workspace_user.last_admin_required'))
            ->not->toBe('messages.workspace_user.last_admin_required');
});
