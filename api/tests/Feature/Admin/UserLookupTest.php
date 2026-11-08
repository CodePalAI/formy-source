<?php

namespace Tests\Feature\Admin;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;

/**
 * Fixture actors are named explicitly, never left to the factory.
 *
 * `UserFactory` fills `name` from Faker's en_US pool, which contains ordinary
 * first names like Dana and Alice — the same shapes the search tests below use
 * as terms. The moderator is a searchable row like any other, so an unnamed one
 * lands in the result set of a name search once every few thousand runs and
 * makes an exact-count assertion fail for a reason that has nothing to do with
 * the search.
 */
function lookupAdmin(): User
{
    Config::set('opnform.admin_emails', ['lookup-admin@example.com']);
    Config::set('opnform.moderator_emails', ['lookup-mod@example.com']);

    return User::factory()->create([
        'email' => 'lookup-admin@example.com',
        'name' => 'Lookup Admin',
    ]);
}

function lookupModerator(): User
{
    Config::set('opnform.admin_emails', ['lookup-admin@example.com']);
    Config::set('opnform.moderator_emails', ['lookup-mod@example.com']);

    return User::factory()->create([
        'email' => 'lookup-mod@example.com',
        'name' => 'Lookup Moderator',
    ]);
}

it('rejects unauthenticated calls to the lookup search', function () {
    $this->getJson('/moderator/search-users?q=anything')->assertStatus(401);
});

it('rejects users who are neither admin nor moderator', function () {
    lookupAdmin();
    $nobody = User::factory()->create(['email' => 'nobody@example.com']);

    $this->actingAs($nobody)
        ->getJson('/moderator/search-users?q=anything')
        ->assertStatus(403);

    $this->actingAs($nobody)
        ->getJson('/moderator/users/' . $nobody->id . '/activity')
        ->assertStatus(403);
});

it('lets a moderator search and finds partial, mixed-case and padded terms', function () {
    $moderator = lookupModerator();

    $target = User::factory()->create([
        'name' => 'Zebra Person',
        'email' => 'zebra.person@example.com',
    ]);
    User::factory()->create(['name' => 'Unrelated', 'email' => 'nope@example.com']);

    foreach (['zebra.per', 'ZEBRA.PER', '  zebra.person@example.com  '] as $term) {
        $payload = $this->actingAs($moderator)
            ->getJson('/moderator/search-users?q=' . urlencode($term))
            ->assertSuccessful()
            ->json();

        expect(array_column($payload['results'], 'id'))->toContain($target->id);
        expect(array_column($payload['results'], 'id'))->not->toContain(1_000_000);
        expect($payload['total'])->toBe(1);
    }
});

it('matches Hebrew names', function () {
    $moderator = lookupModerator();

    $target = User::factory()->create([
        'name' => 'אבי כהן',
        'email' => 'avi@example.com',
    ]);
    User::factory()->create(['name' => 'שרה לוי', 'email' => 'sara@example.com']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=' . urlencode('אבי'))
        ->assertSuccessful()
        ->json();

    expect(array_column($payload['results'], 'id'))->toBe([$target->id]);
});

it('treats SQL wildcards in the term as literal characters', function () {
    $moderator = lookupModerator();

    User::factory()->count(3)->create();
    $underscored = User::factory()->create(['email' => 'a_b@example.com', 'name' => 'Underscore']);

    // `%%` would match every row if the wildcards leaked into the LIKE.
    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=' . urlencode('%%'))
        ->assertSuccessful()
        ->json();

    expect($payload['total'])->toBe(0);
    expect($payload['results'])->toBe([]);

    // `_` is LIKE's single-character wildcard: unescaped, `a_b` would also
    // match `axb`. Escaped, it only matches the literal address.
    User::factory()->create(['email' => 'axb@example.com', 'name' => 'Wildcard bait']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=' . urlencode('a_b@'))
        ->assertSuccessful()
        ->json();

    expect(array_column($payload['results'], 'id'))->toBe([$underscored->id]);
});

it('reports an ambiguous term as several candidates rather than picking one', function () {
    $moderator = lookupModerator();

    $first = User::factory()->create(['name' => 'Dana One', 'email' => 'dana.one@example.com']);
    $second = User::factory()->create(['name' => 'Dana Two', 'email' => 'dana.two@example.com']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=dana')
        ->assertSuccessful()
        ->json();

    expect($payload['total'])->toBe(2);
    expect(array_column($payload['results'], 'id'))
        ->toContain($first->id)
        ->toContain($second->id);
});

it('ranks an exact email above a partial match', function () {
    $moderator = lookupModerator();

    User::factory()->create(['name' => 'Later Signup', 'email' => 'notdana@example.com']);
    $exact = User::factory()->create(['name' => 'Exact', 'email' => 'dana@example.com']);
    User::factory()->create(['name' => 'Newest', 'email' => 'dana-newest@example.com']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=dana@example.com')
        ->assertSuccessful()
        ->json();

    expect($payload['results'][0]['id'])->toBe($exact->id);
});

it('short-circuits an empty or one-character term instead of scanning', function () {
    $moderator = lookupModerator();
    User::factory()->count(3)->create();

    expect($this->actingAs($moderator)->getJson('/moderator/search-users?q=')->json('reason'))
        ->toBe('empty');
    expect($this->actingAs($moderator)->getJson('/moderator/search-users?q=a')->json('reason'))
        ->toBe('too_short');

    // …but a bare numeric id is an exact, indexed match and must still work.
    $target = User::factory()->create();
    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=' . $target->id)
        ->assertSuccessful()
        ->json();

    expect(array_column($payload['results'], 'id'))->toContain($target->id);
});

it('resolves a form slug to its creator', function () {
    $moderator = lookupModerator();

    $creator = User::factory()->create(['name' => 'Form Owner', 'email' => 'owner@example.com']);
    $workspace = Workspace::factory()->create();
    Form::factory()->create([
        'slug' => 'quarterly-survey-2026',
        'workspace_id' => $workspace->id,
        'creator_id' => $creator->id,
        'properties' => [],
    ]);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=quarterly-survey-2026')
        ->assertSuccessful()
        ->json();

    expect(array_column($payload['results'], 'id'))->toContain($creator->id);
});

it('caps the result list and reports that it was truncated', function () {
    $moderator = lookupModerator();

    User::factory()->count(30)->create(['name' => 'Crowded Match']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=' . urlencode('Crowded Match'))
        ->assertSuccessful()
        ->json();

    expect($payload['total'])->toBe(30);
    expect($payload['results'])->toHaveCount(25);
    expect($payload['truncated'])->toBeTrue();
});

it('flags admin accounts so the chooser can explain why they cannot be opened', function () {
    $moderator = lookupModerator();
    $admin = User::factory()->create(['email' => 'lookup-admin@example.com', 'name' => 'Console Admin']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/search-users?q=' . urlencode('Console Admin'))
        ->assertSuccessful()
        ->json();

    expect($payload['results'][0]['id'])->toBe($admin->id);
    expect($payload['results'][0]['is_admin'])->toBeTrue();
});

it('returns only the audit rows belonging to the requested user', function () {
    $moderator = lookupModerator();
    $target = User::factory()->create();
    $other = User::factory()->create();

    AdminAuditLog::create([
        'actor_id' => $moderator->id,
        'actor_role' => AdminAuditLog::ROLE_MODERATOR,
        'action' => 'user.block',
        'target_type' => User::class,
        'target_id' => (string) $target->id,
        'status' => AdminAuditLog::STATUS_SUCCESS,
        'summary' => 'User blocked',
    ]);
    // Legacy/short target type must be matched too.
    AdminAuditLog::create([
        'actor_id' => $moderator->id,
        'actor_role' => AdminAuditLog::ROLE_MODERATOR,
        'action' => 'user.unblock',
        'target_type' => 'User',
        'target_id' => (string) $target->id,
        'status' => AdminAuditLog::STATUS_SUCCESS,
    ]);
    AdminAuditLog::create([
        'actor_id' => $moderator->id,
        'actor_role' => AdminAuditLog::ROLE_MODERATOR,
        'action' => 'user.block',
        'target_type' => User::class,
        'target_id' => (string) $other->id,
        'status' => AdminAuditLog::STATUS_SUCCESS,
    ]);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/users/' . $target->id . '/activity')
        ->assertSuccessful()
        ->json();

    expect($payload['entries'])->toHaveCount(2);
    expect(array_column($payload['entries'], 'action'))
        ->toContain('user.block')
        ->toContain('user.unblock');
});

it('hides the acting operator email from moderators but shows it to admins', function () {
    $admin = lookupAdmin();
    $moderator = lookupModerator();
    $target = User::factory()->create();

    AdminAuditLog::create([
        'actor_id' => $admin->id,
        'actor_role' => AdminAuditLog::ROLE_ADMIN,
        'action' => 'user.block',
        'target_type' => User::class,
        'target_id' => (string) $target->id,
        'status' => AdminAuditLog::STATUS_SUCCESS,
    ]);

    $asModerator = $this->actingAs($moderator)
        ->getJson('/moderator/users/' . $target->id . '/activity')
        ->assertSuccessful()
        ->json('entries.0.actor');

    expect($asModerator)->toHaveKey('name');
    expect($asModerator)->not->toHaveKey('email');

    $asAdmin = $this->actingAs($admin)
        ->getJson('/moderator/users/' . $target->id . '/activity')
        ->assertSuccessful()
        ->json('entries.0.actor');

    expect($asAdmin['email'])->toBe($admin->email);
});

it('exposes the workspace seat and support context on fetch-user', function () {
    $moderator = lookupModerator();

    $target = User::factory()->create(['hear_about_us' => 'friend']);
    $workspace = createUserWorkspace($target);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/fetch-user/' . $target->id)
        ->assertSuccessful()
        ->json();

    // Pre-existing keys must keep their shape — other callers depend on them.
    expect($payload['user']['id'])->toBe($target->id);
    expect($payload['workspaces'][0]['id'])->toBe($workspace->id);
    expect($payload['workspaces'][0])->toHaveKeys(['id', 'name', 'plan', 'forms_count']);

    expect($payload['workspaces'][0]['role'])->not->toBeNull();
    expect($payload['context']['signup_source'])->toBe('friend');
    expect($payload['context'])->toHaveKeys(['plan_tier', 'is_subscribed', 'last_seen_at', 'has_customer']);
});

it('tells a moderator the user is on the signature-form trial, and what started it', function () {
    Config::set('audit.categories.billing', true);
    // Days left are calendar days in Israel time; keep a DST change out of it.
    Carbon::setTestNow('2026-06-10 09:00:00');
    $moderator = lookupModerator();
    $target = User::factory()->create();
    $this->startSignatureTrial($target);
    $form = Form::query()->where('creator_id', $target->id)->sole();

    $context = $this->actingAs($moderator)
        ->getJson('/moderator/fetch-user/' . $target->id)
        ->assertSuccessful()
        ->json('context');

    // A trial renders a plan tier, but it is not a paying customer.
    expect($context['plan_tier'])->toBe('basic')
        ->and($context['billing_source'])->toBe('app_trial')
        ->and($context['trial'])->toMatchArray([
            'kind' => 'app_trial',
            'outcome' => 'active',
            'days_left' => 14,
        ])
        ->and($context['trial']['form'])->toMatchArray(['id' => $form->id, 'slug' => $form->slug]);

    Carbon::setTestNow();
});

it('tells a moderator when the user was recently at checkout, before a free plan is offered', function () {
    $moderator = lookupModerator();
    $target = User::factory()->create();
    createUserWorkspace($target);

    $quiet = $this->actingAs($moderator)->getJson('/moderator/fetch-user/' . $target->id)->assertSuccessful()->json();
    expect($quiet['context']['checkout_intent'])->toBeNull();

    foreach (['pricing.viewed', 'checkout.plan_selected', 'checkout.viewed'] as $action) {
        AdminAuditLog::create(['category' => 'billing', 'actor_id' => $target->id, 'action' => $action, 'status' => 'success']);
    }
    // Outside the 30-day window: not intent any more.
    AdminAuditLog::create(['category' => 'billing', 'actor_id' => $target->id, 'action' => 'checkout.viewed', 'status' => 'success'])
        ->forceFill(['created_at' => now()->subDays(45)])->save();

    $payload = $this->actingAs($moderator)->getJson('/moderator/fetch-user/' . $target->id)->assertSuccessful()->json();

    expect($payload['context']['checkout_intent']['count'])->toBe(3)
        ->and($payload['context']['checkout_intent']['last_at'])->not->toBeNull();
});

it('tags an unresolvable identifier so the UI can show "not found" instead of an incident', function () {
    $moderator = lookupModerator();

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/fetch-user/99999999')
        ->assertStatus(400)
        ->json();

    expect($payload['reason'])->toBe('not_found');
    // The human message other callers already read must survive unchanged.
    expect($payload)->toHaveKey('message');
});

it('tags an admin account distinctly from a missing one', function () {
    $moderator = lookupModerator();
    $admin = User::factory()->create(['email' => 'lookup-admin@example.test']);
    Config::set('opnform.admin_emails', [$admin->email]);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/fetch-user/' . $admin->id)
        ->assertStatus(400)
        ->json();

    expect($payload['reason'])->toBe('is_admin');
});
