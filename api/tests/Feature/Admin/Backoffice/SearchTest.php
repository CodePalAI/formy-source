<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;

function searchAdmin(): User
{
    Config::set('opnform.admin_emails', ['search-admin@example.com']);
    Config::set('opnform.moderator_emails', ['search-admin@example.com']);

    return User::factory()->create(['email' => 'search-admin@example.com']);
}

function searchModeratorOnly(): User
{
    Config::set('opnform.admin_emails', ['search-admin@example.com']);
    Config::set('opnform.moderator_emails', ['search-admin@example.com', 'search-mod@example.com']);

    return User::factory()->create(['email' => 'search-mod@example.com']);
}

it('rejects unauthenticated calls to the backoffice search', function () {
    $this->getJson('/admin/search?q=anything')->assertStatus(401);
});

it('rejects moderator-only users from the backoffice search', function () {
    $this->actingAs(searchModeratorOnly())
        ->getJson('/admin/search?q=anything')
        ->assertStatus(403);
});

it('returns matching users, forms and workspaces for one term', function () {
    $admin = searchAdmin();

    $target = User::factory()->create([
        'name' => 'Zebra Person',
        'email' => 'zebra@example.com',
    ]);
    User::factory()->create(['name' => 'Unrelated', 'email' => 'nope@example.com']);

    $workspace = Workspace::factory()->create(['name' => 'Zebra Workspace']);
    Workspace::factory()->create(['name' => 'Other Workspace']);

    Form::factory()->create([
        'title' => 'Zebra Feedback Form',
        'workspace_id' => $workspace->id,
        'creator_id' => $target->id,
        'properties' => [],
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/search?q=zebra')
        ->assertSuccessful()
        ->json();

    expect($payload['query'])->toBe('zebra');
    expect(collect($payload['users'])->pluck('email'))->toContain('zebra@example.com');
    expect(collect($payload['users'])->pluck('email'))->not->toContain('nope@example.com');
    expect(collect($payload['forms'])->pluck('title'))->toContain('Zebra Feedback Form');
    expect(collect($payload['workspaces'])->pluck('name'))->toContain('Zebra Workspace');
    expect(collect($payload['workspaces'])->pluck('name'))->not->toContain('Other Workspace');
});

it('returns empty sections for a term below the minimum length', function () {
    $admin = searchAdmin();
    User::factory()->create(['name' => 'Ann', 'email' => 'a@example.com']);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/search?q=a')
        ->assertSuccessful()
        ->json();

    expect($payload['users'])->toBe([]);
    expect($payload['forms'])->toBe([]);
    expect($payload['workspaces'])->toBe([]);
});

it('caps each section to the section limit', function () {
    $admin = searchAdmin();

    for ($i = 0; $i < 8; $i++) {
        User::factory()->create(['email' => "capped{$i}@example.com", 'name' => "Capped {$i}"]);
    }

    $payload = $this->actingAs($admin)
        ->getJson('/admin/search?q=capped')
        ->assertSuccessful()
        ->json();

    expect($payload['users'])->toHaveCount(5);
});

it('treats wildcard characters in the term as literals', function () {
    $admin = searchAdmin();
    User::factory()->create(['name' => 'Percent', 'email' => 'percent@example.com']);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/search?q=' . urlencode('%%'))
        ->assertSuccessful()
        ->json();

    // A naive LIKE would turn '%%' into "match everything".
    expect($payload['users'])->toBe([]);
});

it('searches case-insensitively on the production driver', function () {
    $admin = searchAdmin();
    User::factory()->create(['name' => 'Sharon Hintz', 'email' => 'sharon@example.com']);

    // PostgreSQL's LIKE is case-sensitive; SQLite's is not. A behavioural
    // assertion therefore passes on the test driver whether or not the bug is
    // present, so this pins the emitted SQL instead: the operator must follow
    // the driver, and the escape character must always be spelled out (SQLite
    // has no default escape character at all).
    $statements = [];
    DB::listen(function ($query) use (&$statements) {
        $statements[] = $query->sql;
    });

    $this->actingAs($admin)
        ->getJson('/admin/search?q=' . urlencode('SHARON'))
        ->assertSuccessful();

    $userSql = strtolower(
        collect($statements)->first(fn (string $sql) => str_contains($sql, 'from "users"')) ?? ''
    );

    expect($userSql)->not->toBe('');

    $driver = DB::connection()->getDriverName();
    $expected = $driver === 'pgsql' ? 'ilike' : 'like';
    $wrong = $driver === 'pgsql' ? 'like' : 'ilike';

    // `\b` does not match between the `i` and `l` of `ilike`, so `\blike` picks
    // out bare LIKEs only. Asserting over the whole statement — rather than
    // over the predicates that already look right — is what makes this catch a
    // *partial* revert, where one clause is fixed and its neighbour is not.
    expect(preg_match('/\b' . $wrong . ' \?/', $userSql))
        ->toBe(0, "every predicate must use `{$expected}` on {$driver}: {$userSql}");
    expect(preg_match('/\b' . $expected . ' \?(?! escape)/', $userSql))
        ->toBe(0, "every LIKE predicate must spell out `escape '!'`: {$userSql}");
    expect(preg_match('/\b' . $expected . " \\? escape '!'/", $userSql))
        ->toBeGreaterThan(0, "the search must actually issue a LIKE: {$userSql}");
});

it('exposes the blocked and verified flags the palette renders', function () {
    $admin = searchAdmin();
    User::factory()->create([
        'name' => 'Blocked Yak',
        'email' => 'yak@example.com',
        'blocked_at' => now(),
        'email_verified_at' => null,
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/search?q=yak')
        ->assertSuccessful()
        ->json();

    expect($payload['users'][0]['is_blocked'])->toBeTrue();
    expect($payload['users'][0]['is_verified'])->toBeFalse();
});
