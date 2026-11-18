<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Auth\Events\Verified;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Event;

/**
 * Fixture actors are named explicitly, never left to the factory.
 *
 * `UserFactory` fills `name` from Faker's en_US pool, which contains ordinary
 * first names like Alice, Dana and Sharon — the same shapes the search tests
 * below use as terms. An unnamed admin therefore joins the result set of a
 * name search once every few thousand runs, and the failure reads as a broken
 * filter rather than as the fixture collision it is.
 */
function backofficeAdminUser(): User
{
    Config::set('opnform.admin_emails', ['admin@example.com']);
    Config::set('opnform.moderator_emails', ['admin@example.com']);
    return User::factory()->create([
        'email' => 'admin@example.com',
        'name' => 'Backoffice Admin',
    ]);
}

function backofficeModeratorOnly(): User
{
    Config::set('opnform.admin_emails', ['admin@example.com']);
    Config::set('opnform.moderator_emails', ['admin@example.com', 'mod@example.com']);
    return User::factory()->create([
        'email' => 'mod@example.com',
        'name' => 'Backoffice Moderator',
    ]);
}

it('rejects unauthenticated calls to the admin overview', function () {
    $this->getJson('/admin/overview')->assertStatus(401);
});

it('rejects moderator-only users from the admin overview', function () {
    $moderator = backofficeModeratorOnly();
    $this->actingAs($moderator)
        ->getJson('/admin/overview')
        ->assertStatus(403);
});

it('returns operational counts for admins', function () {
    $admin = backofficeAdminUser();
    User::factory()->count(3)->create();

    $payload = $this->actingAs($admin)
        ->getJson('/admin/overview')
        ->assertSuccessful()
        ->json();

    expect($payload)->toHaveKeys([
        'generated_at',
        'users',
        'workspaces',
        'forms',
        'subscriptions',
        'audit',
    ]);
    expect($payload['users']['total'])->toBeGreaterThanOrEqual(4);
});

it('paginates and filters the admin users list', function () {
    $admin = backofficeAdminUser();
    User::factory()->create(['email' => 'alice@example.com', 'name' => 'Alice']);
    User::factory()->create(['email' => 'bob@example.com', 'name' => 'Bob']);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users?q=alice')
        ->assertSuccessful()
        ->json();

    // Exactly the searched row — not a superset that happens to contain it.
    // Asserting the emails rather than the count is what makes a failure here
    // legible: "size 2 matches expected size 1" says nothing about which extra
    // account the search pulled in.
    expect(collect($payload['data'])->pluck('email')->all())->toBe(['alice@example.com']);
    expect($payload)->toHaveKey('meta');
});

it('lets admins force verify a user email idempotently', function () {
    $admin = backofficeAdminUser();
    $target = User::factory()->create(['email_verified_at' => null]);
    Event::fake([Verified::class]);

    $firstResponse = $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification")
        ->assertSuccessful();

    $verifiedAt = $firstResponse->json('email_verified_at');
    expect($verifiedAt)->not->toBeNull();
    expect($target->fresh()->hasVerifiedEmail())->toBeTrue();
    Event::assertDispatchedTimes(Verified::class, 1);

    $firstAuditLog = AdminAuditLog::query()
        ->where('action', 'user.email.verify')
        ->sole();
    expect($firstAuditLog->actor_id)->toBe($admin->id);
    expect($firstAuditLog->target_id)->toBe((string) $target->id);
    expect($firstAuditLog->meta)->toMatchArray([
        'email' => $target->email,
        'changed' => true,
    ]);

    $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification")
        ->assertSuccessful()
        ->assertJsonPath('email_verified_at', $verifiedAt);

    Event::assertDispatchedTimes(Verified::class, 1);
    expect(AdminAuditLog::query()->where('action', 'user.email.verify')->count())->toBe(2);
    expect(AdminAuditLog::query()->where('action', 'user.email.verify')->latest('id')->value('meta'))
        ->toMatchArray(['changed' => false]);
});

it('rejects moderators when forcing user email verification', function () {
    $moderator = backofficeModeratorOnly();
    $target = User::factory()->create(['email_verified_at' => null]);

    $this->actingAs($moderator)
        ->patchJson("/admin/users/{$target->id}/email-verification")
        ->assertForbidden();

    expect($target->fresh()->hasVerifiedEmail())->toBeFalse();
});

it('resolves admin user plans with constant billing queries', function () {
    $admin = backofficeAdminUser();
    User::factory()->count(25)->create();

    $queries = [];
    $billingQueries = [];
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$queries, &$billingQueries) {
        $sql = strtolower($query->sql);
        $queries[] = $sql;
        if (str_contains($sql, 'subscriptions') || str_contains($sql, 'licenses')) {
            $billingQueries[] = $sql;
        }
    });

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users?per_page=25')
        ->assertSuccessful()
        ->json('data');

    expect($payload)->toHaveCount(25);
    // Constant, not per-row: 25 users must not cost 25 queries. The budget
    // covers the page, its aggregates, the two billing lookups, one
    // account-feature-flag check — which only reaches the database here
    // because the test cache starts cold; in production it is a cached read
    // that also decides whether the flag relation is worth loading at all —
    // and the one `user_page_views` read that gives every listed row its
    // current page (PageActivity::currentPages).
    expect(count($queries))->toBeLessThanOrEqual(8);
    expect($billingQueries)->toHaveCount(2);
    expect($payload[0])->toHaveKey('plan_tier');
    expect($payload[0])->not->toHaveKeys([
        'is_pro',
        'is_subscribed',
        'has_enterprise_subscription',
    ]);
});

it('preserves paid tiers in the admin users list', function () {
    $admin = backofficeAdminUser();
    $lite = $this->createUserOnTier('lite');
    $basic = $this->createUserOnTier('basic');
    $pro = $this->createUserOnTier('pro');
    $enterprise = User::factory()->create();
    $enterprise->subscriptions()->create([
        'type' => 'enterprise',
        'paddle_id' => \Illuminate\Support\Str::random(),
        'status' => 'active',
    ]);

    $users = collect($this->actingAs($admin)
        ->getJson('/admin/users')
        ->assertSuccessful()
        ->json('data'))
        ->keyBy('id');

    expect($users[$lite->id]['plan_tier'])->toBe('lite');
    expect($users[$basic->id]['plan_tier'])->toBe('basic');
    expect($users[$pro->id]['plan_tier'])->toBe('pro');
    expect($users[$enterprise->id]['plan_tier'])->toBe('enterprise');
});

it('writes an audit row when an admin blocks a user via /moderator', function () {
    $admin = backofficeAdminUser();
    $target = User::factory()->create();

    expect(AdminAuditLog::query()->count())->toBe(0);

    $this->actingAs($admin)
        ->postJson('/moderator/block-user', [
            'user_id' => $target->id,
            'reason' => 'Audit-logged block test',
        ])
        ->assertSuccessful();

    $log = AdminAuditLog::query()->where('action', 'user.block')->first();
    expect($log)->not->toBeNull();
    expect($log->actor_id)->toBe($admin->id);
    expect($log->actor_role)->toBe('admin');
    expect($log->target_type)->toBe(User::class);
    expect($log->target_id)->toBe((string) $target->id);
    expect($log->status)->toBe('success');
    expect($log->meta)->toHaveKey('reason');
});

it('exposes audit logs to admins only', function () {
    config(['app.locale' => 'he']);

    $admin = backofficeAdminUser();
    AdminAuditLog::create([
        'actor_id' => $admin->id,
        'actor_role' => 'admin',
        'action' => 'test.action',
        'status' => 'success',
        'summary' => 'Seeded for test',
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/audit-logs')
        ->assertSuccessful()
        ->json();

    expect($payload['data'])->not->toBeEmpty();
    expect($payload['data'][0]['action'])->toBe('test.action');
    // The Hebrew-first console must never render a caller's English note in the
    // table. An action with no sentence of its own now says nothing at all —
    // the generic "בוצעה פעולת ניהול." was identical on every row and buried
    // the ones that carried real detail — but the recorded note is still
    // reachable on the technical detail panel.
    expect($payload['data'][0]['summary'])->toBeNull();
    expect($payload['data'][0]['detail'])->toBe('Seeded for test');
});

it('rejects moderators on /admin/users', function () {
    $moderator = backofficeModeratorOnly();
    $this->actingAs($moderator)
        ->getJson('/admin/users')
        ->assertStatus(403);
});

it('rejects moderator-only users from the admin form view', function () {
    $moderator = backofficeModeratorOnly();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['title' => 'Moderator blocked form']);

    $this->actingAs($moderator)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertStatus(403);
});

it('returns a single form structure to admins via the form view', function () {
    $admin = backofficeAdminUser();
    $owner = User::factory()->create(['email' => 'owner@example.com', 'name' => 'Owner']);
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, [
        'title' => 'Admin viewable form',
        'visibility' => 'draft',
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json();

    expect($payload['slug'])->toBe($form->slug);
    expect($payload['title'])->toBe('Admin viewable form');
    // Renderable structure is present so the admin can see what the user built,
    // even though the form is a non-public draft.
    expect($payload)->toHaveKey('properties');
    expect($payload['creator']['email'])->toBe('owner@example.com');
    // View-only: owner-only operational data is never exposed to a non-owner admin.
    expect($payload)->not->toHaveKey('submissions_url');
});

it('bypasses password protection in the admin form view', function () {
    $admin = backofficeAdminUser();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, [
        'title' => 'Secret form',
        'password' => 'super-secret',
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json();

    // Admin sees the real structure, not the truncated password-protected shape.
    expect($payload['title'])->toBe('Secret form');
    expect($payload['properties'])->not->toBeEmpty();
    // The password itself is never exposed (model-hidden + non-owner gate).
    expect($payload)->not->toHaveKey('password');
});

it('exposes soft-deleted forms in the admin form view', function () {
    $admin = backofficeAdminUser();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['title' => 'Trashed form']);
    $form->delete();

    $payload = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json();

    expect($payload['slug'])->toBe($form->slug);
    expect($payload['deleted_at'])->not->toBeNull();
});

it('returns 404 for an unknown form slug in the admin form view', function () {
    $admin = backofficeAdminUser();

    $this->actingAs($admin)
        ->getJson('/admin/forms/does-not-exist')
        ->assertStatus(404);
});

it('clones a customer form into the admin workspace without touching the source', function () {
    $admin = backofficeAdminUser();
    $adminWorkspace = $this->createUserWorkspace($admin);
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace, [
        'title' => 'Customer form',
        'visibility' => 'public',
        'password' => 'super-secret',
    ]);

    $payload = $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful()
        ->json();

    $clone = Form::findOrFail($payload['new_form']['id']);

    expect($clone->id)->not->toBe($form->id);
    expect($clone->workspace_id)->toBe($adminWorkspace->id);
    expect($clone->creator_id)->toBe($admin->id);
    expect($clone->slug)->not->toBe($form->slug);
    expect($clone->title)->toContain('Customer form');
    // Inert copy: never published, never carrying the customer's access password.
    expect($clone->visibility)->toBe('draft');
    expect($clone->published_at)->toBeNull();
    expect($clone->password)->toBeNull();
    expect($clone->properties)->toEqual($form->properties);

    // The customer's form is byte-for-byte untouched.
    $form->refresh();
    expect($form->workspace_id)->toBe($ownerWorkspace->id);
    expect($form->creator_id)->toBe($owner->id);
    expect($form->visibility)->toBe('public');
    expect($form->title)->toBe('Customer form');

    expect(AdminAuditLog::where('action', 'form.admin_clone')->count())->toBe(1);
});

it('describes the clone with the admin workspace, never the customer one', function () {
    $admin = backofficeAdminUser();
    $adminWorkspace = $this->createUserWorkspace($admin);
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $ownerWorkspace->update(['name' => 'Customer Ltd']);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Customer form']);

    $payload = $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful()
        ->json();

    // The serialized clone must not describe the customer's tenant: the admin
    // caches this payload as one of their own forms.
    expect($payload['new_form']['workspace_id'])->toBe($adminWorkspace->id);
    expect($payload['new_form']['workspace']['id'])->toBe($adminWorkspace->id);
    expect($payload['new_form']['workspace']['name'])->not->toBe('Customer Ltd');
});

it('clones into an explicitly requested workspace the admin belongs to', function () {
    $admin = backofficeAdminUser();
    $this->createUserWorkspace($admin);
    $secondWorkspace = $this->createUserWorkspace($admin);
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Pick a workspace']);

    $payload = $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'workspace_id' => $secondWorkspace->id,
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful()
        ->json();

    expect(Form::findOrFail($payload['new_form']['id'])->workspace_id)->toBe($secondWorkspace->id);
});

it('refuses to clone into a workspace the admin does not belong to', function () {
    $admin = backofficeAdminUser();
    $this->createUserWorkspace($admin);
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Not yours']);

    $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'workspace_id' => $ownerWorkspace->id,
        ])
        ->assertStatus(403);

    expect(Form::where('workspace_id', $ownerWorkspace->id)->count())->toBe(1);
});

it('clones soft-deleted forms as live drafts', function () {
    $admin = backofficeAdminUser();
    $adminWorkspace = $this->createUserWorkspace($admin);
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Trashed source']);
    $form->delete();

    $payload = $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful()
        ->json();

    $clone = Form::findOrFail($payload['new_form']['id']);
    expect($clone->deleted_at)->toBeNull();
    expect($clone->workspace_id)->toBe($adminWorkspace->id);
});

it('rejects moderator-only users from cloning a form', function () {
    $moderator = backofficeModeratorOnly();
    $this->createUserWorkspace($moderator);
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Moderator blocked clone']);

    $this->actingAs($moderator)
        ->postJson('/admin/forms/' . $form->slug . '/clone')
        ->assertStatus(403);
});
