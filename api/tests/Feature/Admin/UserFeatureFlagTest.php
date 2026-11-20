<?php

namespace Tests\Feature\Admin;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Models\UserFeatureFlag;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Morning\MorningAvailability;
use Illuminate\Support\Facades\Config;

/*
|--------------------------------------------------------------------------
| Feature flag admin endpoints
|--------------------------------------------------------------------------
|
| The support desk's write path into the override layer. A flag can hand a
| customer a capability nobody paid for, so these tests care as much about
| who is refused as about the toggle working.
|
*/

function featureFlagModerator(): User
{
    Config::set('opnform.moderator_emails', ['flags@moderator.com']);

    return User::factory()->create(['email' => 'flags@moderator.com']);
}

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'morning.enabled' => false]);
});

it('lists every declared flag with the user state', function () {
    $moderator = featureFlagModerator();
    $user = User::factory()->create();

    $response = $this->actingAs($moderator)
        ->getJson('/moderator/users/' . $user->id . '/feature-flags')
        ->assertSuccessful();

    $response->assertJsonPath('user_id', $user->id)
        ->assertJsonPath('system_enabled', true)
        ->assertJsonPath('flags.0.key', 'morning_integration')
        ->assertJsonPath('flags.0.enabled', false);
});

it('turns a flag on and grants the capability behind it', function () {
    $moderator = featureFlagModerator();
    $user = User::factory()->create();
    $workspace = $this->createUserWorkspace($user);

    expect(MorningAvailability::isAvailable($workspace))->toBeFalse();

    $this->actingAs($moderator)
        ->postJson('/moderator/users/' . $user->id . '/feature-flags', [
            'flag' => 'morning_integration',
            'enabled' => true,
            'note' => 'pilot customer',
        ])
        ->assertSuccessful()
        ->assertJsonPath('flags.0.enabled', true)
        ->assertJsonPath('flags.0.note', 'pilot customer');

    expect(FeatureFlags::userHas($user->fresh(), 'morning_integration'))->toBeTrue()
        ->and(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();
});

it('records who granted the flag', function () {
    $moderator = featureFlagModerator();
    $user = User::factory()->create();

    $this->actingAs($moderator)
        ->postJson('/moderator/users/' . $user->id . '/feature-flags', [
            'flag' => 'morning_integration',
            'enabled' => true,
        ])
        ->assertSuccessful()
        ->assertJsonPath('flags.0.granted_by.id', $moderator->id);

    expect(UserFeatureFlag::where('user_id', $user->id)->sole()->granted_by)
        ->toBe($moderator->id);
});

it('audits every flag change', function () {
    // A flag can hand out an irreversible capability. "Who turned this on, for
    // whom, and why" has to outlive the person who did it.
    $moderator = featureFlagModerator();
    $user = User::factory()->create();

    $this->actingAs($moderator)
        ->postJson('/moderator/users/' . $user->id . '/feature-flags', [
            'flag' => 'morning_integration',
            'enabled' => true,
            'note' => 'signed pilot agreement',
        ])
        ->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'user.feature_flag')->sole();

    expect($entry->actor_id)->toBe($moderator->id)
        ->and((int) $entry->target_id)->toBe($user->id)
        ->and($entry->meta['flag'])->toBe('morning_integration')
        ->and($entry->meta['enabled'])->toBeTrue()
        ->and($entry->meta['note'])->toBe('signed pilot agreement');
});

it('turns a flag back off', function () {
    $moderator = featureFlagModerator();
    $user = User::factory()->create();
    $workspace = $this->createUserWorkspace($user);

    FeatureFlags::set($user, 'morning_integration', true);
    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();

    $this->actingAs($moderator)
        ->postJson('/moderator/users/' . $user->id . '/feature-flags', [
            'flag' => 'morning_integration',
            'enabled' => false,
        ])
        ->assertSuccessful()
        ->assertJsonPath('flags.0.enabled', false);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeFalse();
});

it('rejects a flag that is not in the registry', function () {
    $moderator = featureFlagModerator();
    $user = User::factory()->create();

    $this->actingAs($moderator)
        ->postJson('/moderator/users/' . $user->id . '/feature-flags', [
            'flag' => 'not_a_real_flag',
            'enabled' => true,
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors('flag');

    expect(UserFeatureFlag::count())->toBe(0);
});

it('refuses to flag an admin account', function () {
    $moderator = featureFlagModerator();

    Config::set('opnform.admin_emails', ['staff@example.com']);
    $admin = User::factory()->create(['email' => 'staff@example.com']);

    $this->actingAs($moderator)
        ->postJson('/moderator/users/' . $admin->id . '/feature-flags', [
            'flag' => 'morning_integration',
            'enabled' => true,
        ])
        ->assertStatus(403);

    expect(UserFeatureFlag::count())->toBe(0)
        ->and(AdminAuditLog::where('action', 'user.feature_flag')->sole()->status)
        ->toBe(AdminAuditLog::STATUS_FAILURE);
});

it('refuses an ordinary user, reading and writing alike', function () {
    $outsider = User::factory()->create();
    $target = User::factory()->create();

    $this->actingAs($outsider)
        ->getJson('/moderator/users/' . $target->id . '/feature-flags')
        ->assertForbidden();

    $this->actingAs($outsider)
        ->postJson('/moderator/users/' . $target->id . '/feature-flags', [
            'flag' => 'morning_integration',
            'enabled' => true,
        ])
        ->assertForbidden();

    expect(UserFeatureFlag::count())->toBe(0);
});

it('refuses an anonymous caller', function () {
    $target = User::factory()->create();

    $this->postJson('/moderator/users/' . $target->id . '/feature-flags', [
        'flag' => 'morning_integration',
        'enabled' => true,
    ])->assertUnauthorized();

    expect(UserFeatureFlag::count())->toBe(0);
});

it('tells the panel when the master switch has disabled every grant', function () {
    $moderator = featureFlagModerator();
    $user = User::factory()->create();
    FeatureFlags::set($user, 'morning_integration', true);

    config(['feature-flags.enabled' => false]);

    $this->actingAs($moderator)
        ->getJson('/moderator/users/' . $user->id . '/feature-flags')
        ->assertSuccessful()
        ->assertJsonPath('system_enabled', false)
        ->assertJsonPath('flags.0.enabled', true)
        ->assertJsonPath('flags.0.effective', false);
});

it('shows enabled flags on the backoffice user list', function () {
    Config::set('opnform.admin_emails', ['listadmin@example.com']);
    $admin = User::factory()->create(['email' => 'listadmin@example.com']);

    $user = User::factory()->create();
    FeatureFlags::set($user, 'morning_integration', true);

    $response = $this->actingAs($admin)
        ->getJson('/admin/users?search=' . urlencode($user->email))
        ->assertSuccessful();

    $row = collect($response->json('data'))->firstWhere('id', $user->id);

    expect($row)->not->toBeNull()
        ->and($row['feature_flags'])->toBe(['morning_integration']);
});

it('always sends the flag list, even where nobody holds one', function () {
    // The relation is only eager-loaded on installs that have grants, so the
    // key would otherwise appear and vanish with a condition the client has no
    // way to see.
    Config::set('opnform.admin_emails', ['listadmin2@example.com']);
    $admin = User::factory()->create(['email' => 'listadmin2@example.com']);
    $user = User::factory()->create();

    $response = $this->actingAs($admin)
        ->getJson('/admin/users?search=' . urlencode($user->email))
        ->assertSuccessful();

    expect(collect($response->json('data'))->firstWhere('id', $user->id)['feature_flags'])
        ->toBe([]);
});

it('reads a page of flagged users without a query per row', function () {
    // Badging the list must stay a fixed cost. One query for the page is the
    // point of eager-loading it; 25 would make the column unshippable.
    Config::set('opnform.admin_emails', ['listadmin3@example.com']);
    $admin = User::factory()->create(['email' => 'listadmin3@example.com']);

    $users = User::factory()->count(25)->create();
    foreach ($users as $user) {
        FeatureFlags::set($user, 'morning_integration', true);
    }

    $flagQueries = 0;
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$flagQueries) {
        if (str_contains(strtolower($query->sql), 'user_feature_flags')) {
            $flagQueries++;
        }
    });

    $this->actingAs($admin)
        ->getJson('/admin/users?per_page=25')
        ->assertSuccessful();

    // One to decide whether any flag is live at all, one to load the page's.
    expect($flagQueries)->toBeLessThanOrEqual(2);
});
