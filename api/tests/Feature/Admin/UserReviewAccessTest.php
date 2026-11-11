<?php

namespace Tests\Feature\Admin;

use App\Models\AdminAuditLog;
use App\Models\Review\ReviewWorkspaceAccess;
use App\Models\User;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Support\Facades\Config;

/*
|--------------------------------------------------------------------------
| "עין שנייה" from the support desk
|--------------------------------------------------------------------------
|
| The admin panel's per-account switch for the proposal review: it opens or
| closes the allowlist for every workspace the account administers, records
| who did it and why, and never touches the entitlement seal.
|
*/

function reviewAccessModerator(): User
{
    Config::set('opnform.moderator_emails', ['review@moderator.com']);

    return User::factory()->create(['email' => 'review@moderator.com']);
}

it('shows the account closed until it is switched on, then open in every workspace it administers', function () {
    $moderator = reviewAccessModerator();
    $owner = User::factory()->create();
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $elsewhere = $this->createUserWorkspace(User::factory()->create());
    $elsewhere->users()->attach($owner->id, ['role' => User::ROLE_USER]);

    $this->actingAs($moderator)->getJson("/moderator/users/{$owner->id}/review-access")
        ->assertSuccessful()
        ->assertJsonPath('user_id', $owner->id)
        ->assertJsonPath('enabled', false)
        ->assertJsonPath('partial', false)
        ->assertJsonCount(2, 'workspaces');

    $fingerprint = app(NativeEntitlementManifest::class)->fingerprint();

    $this->actingAs($moderator)->postJson("/moderator/users/{$owner->id}/review-access", ['enabled' => true, 'note' => 'pilot, DPA signed'])
        ->assertSuccessful()
        ->assertJsonPath('enabled', true)
        ->assertJsonPath('workspaces.0.enabled', true)
        ->assertJsonPath('workspaces.0.note', 'pilot, DPA signed')
        ->assertJsonPath('workspaces.0.enabled_by.id', $moderator->id);

    expect(ReviewWorkspaceAccess::query()->whereIn('workspace_id', [$first->id, $second->id])->count())->toBe(2)
        ->and(ReviewWorkspaceAccess::find($elsewhere->id))->toBeNull()
        ->and(app(NativeEntitlementManifest::class)->fingerprint())->toBe($fingerprint);

    $audit = AdminAuditLog::query()->where('action', 'user.review_access')->latest('id')->first();
    expect($audit)->not->toBeNull()
        ->and($audit->meta['enabled'] ?? null)->toBeTrue()
        ->and($audit->meta['note'] ?? null)->toBe('pilot, DPA signed');

    $this->actingAs($owner)->getJson(route('review.access', $first))->assertOk()->assertJsonPath('enabled', true);
});

it('reads partly open when only some of the workspaces are, and closes them all', function () {
    $moderator = reviewAccessModerator();
    $owner = User::factory()->create();
    $first = $this->createUserWorkspace($owner);
    $this->createUserWorkspace($owner);
    app(\App\Service\Review\ReviewAccess::class)->enable($first);

    $this->actingAs($moderator)->getJson("/moderator/users/{$owner->id}/review-access")
        ->assertJsonPath('enabled', false)
        ->assertJsonPath('partial', true);

    $this->actingAs($moderator)->postJson("/moderator/users/{$owner->id}/review-access", ['enabled' => false])
        ->assertSuccessful()
        ->assertJsonPath('enabled', false)
        ->assertJsonPath('partial', false);

    expect(ReviewWorkspaceAccess::query()->count())->toBe(0);
    $this->actingAs($owner)->getJson(route('review.access', $first))->assertOk()->assertJsonPath('enabled', false);
});

it('refuses an account that administers no workspace, a missing answer, and anyone who is not staff', function () {
    $moderator = reviewAccessModerator();
    $member = User::factory()->create();

    $this->actingAs($moderator)->postJson("/moderator/users/{$member->id}/review-access", ['enabled' => true])
        ->assertStatus(422)
        ->assertJsonPath('message', trans('messages.admin.review_access_no_workspace'));

    $owner = User::factory()->create();
    $this->createUserWorkspace($owner);
    $this->actingAs($moderator)->postJson("/moderator/users/{$owner->id}/review-access", [])->assertStatus(422);

    $this->actingAs(User::factory()->create())->getJson("/moderator/users/{$owner->id}/review-access")->assertForbidden();
    $this->actingAs(User::factory()->create())->postJson("/moderator/users/{$owner->id}/review-access", ['enabled' => true])->assertForbidden();
    expect(ReviewWorkspaceAccess::query()->count())->toBe(0);
});
