<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\WorkspaceController;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use ReflectionMethod;

function workspaceAdmin(): User
{
    Config::set('opnform.admin_emails', ['ws-admin@example.com']);
    Config::set('opnform.moderator_emails', ['ws-admin@example.com']);

    return User::factory()->create(['email' => 'ws-admin@example.com']);
}

function makeWorkspace(string $name, array $attributes = []): Workspace
{
    return Workspace::factory()->create(array_merge(['name' => $name], $attributes));
}

function attachMember(Workspace $workspace, User $user, string $role = 'user'): void
{
    $user->workspaces()->syncWithoutDetaching([$workspace->id => ['role' => $role]]);
}

function addForms(Workspace $workspace, User $creator, int $count): void
{
    Form::factory()->count($count)->create([
        'workspace_id' => $workspace->id,
        'creator_id' => $creator->id,
        'properties' => [],
    ]);
}

it('produces member and form counts without a query per row', function () {
    $admin = workspaceAdmin();

    for ($i = 0; $i < 12; $i++) {
        $workspace = makeWorkspace("Counted {$i}");
        $member = User::factory()->create();
        attachMember($workspace, $member, 'admin');
        attachMember($workspace, User::factory()->create());
        addForms($workspace, $member, 2);
    }

    // Warm-up: the auth middleware writes `last_seen_at` on the first
    // authenticated request of the window, which would otherwise show up as a
    // difference between the two measurements.
    $this->actingAs($admin)->getJson('/admin/workspaces?per_page=1')->assertSuccessful();

    $phase = null;
    $queries = ['small' => 0, 'large' => 0];
    DB::listen(function () use (&$queries, &$phase) {
        if ($phase !== null) {
            $queries[$phase]++;
        }
    });

    // Two page sizes, same request shape. If any count were computed per row
    // the larger page would cost strictly more queries.
    $phase = 'small';
    $this->actingAs($admin)->getJson('/admin/workspaces?per_page=3')->assertSuccessful();

    $phase = 'large';
    $this->actingAs($admin)->getJson('/admin/workspaces?per_page=12')->assertSuccessful();

    $phase = null;

    expect($queries['large'])->toBe($queries['small'])
        ->and($queries['small'])->toBeLessThanOrEqual(8);
});

it('reports the real member and form counts', function () {
    $admin = workspaceAdmin();
    $workspace = makeWorkspace('Counted workspace');
    $owner = User::factory()->create();
    attachMember($workspace, $owner, 'admin');
    attachMember($workspace, User::factory()->create());
    attachMember($workspace, User::factory()->create());
    addForms($workspace, $owner, 4);

    $row = collect($this->actingAs($admin)
        ->getJson('/admin/workspaces?q=Counted')
        ->assertSuccessful()
        ->json('data'))->firstWhere('id', $workspace->id);

    expect($row['members_count'])->toBe(3)
        ->and($row['forms_count'])->toBe(4)
        ->and($row['owners_count'])->toBe(1);
});

it('excludes soft-deleted forms from the form count so it agrees with the forms tab', function () {
    $admin = workspaceAdmin();
    $workspace = makeWorkspace('Trash holder');
    $owner = User::factory()->create();
    attachMember($workspace, $owner, 'admin');
    addForms($workspace, $owner, 3);

    Form::where('workspace_id', $workspace->id)->first()->delete();

    $row = collect($this->actingAs($admin)
        ->getJson('/admin/workspaces?q=Trash+holder')
        ->assertSuccessful()
        ->json('data'))->firstWhere('id', $workspace->id);

    $formsTabCount = collect($this->actingAs($admin)
        ->getJson('/admin/forms?state=active&per_page=100')
        ->assertSuccessful()
        ->json('data'))->where('workspace_id', $workspace->id)->count();

    expect($row['forms_count'])->toBe(2)
        ->and($row['forms_count'])->toBe($formsTabCount);
});

it('reports the newest form date as the activity signal, and nothing for empty workspaces', function () {
    $admin = workspaceAdmin();
    $owner = User::factory()->create();

    $empty = makeWorkspace('Signal empty');
    attachMember($empty, $owner, 'admin');

    $used = makeWorkspace('Signal used');
    attachMember($used, $owner, 'admin');
    addForms($used, $owner, 1);
    Form::where('workspace_id', $used->id)->update(['created_at' => now()->subDays(3)]);

    $rows = collect($this->actingAs($admin)
        ->getJson('/admin/workspaces?q=Signal')
        ->assertSuccessful()
        ->json('data'))->keyBy('id');

    expect($rows[$empty->id])->not->toHaveKey('last_form_at')
        ->and($rows[$used->id]['last_form_at'])->toStartWith(now()->subDays(3)->format('Y-m-d'));
});

it('escapes SQL wildcards instead of matching everything', function () {
    $admin = workspaceAdmin();
    makeWorkspace('Plain name');
    makeWorkspace('100% legit');

    $wildcard = $this->actingAs($admin)->getJson('/admin/workspaces?q=' . urlencode('%'))
        ->assertSuccessful()->json();
    $underscore = $this->actingAs($admin)->getJson('/admin/workspaces?q=' . urlencode('_'))
        ->assertSuccessful()->json();
    $literal = $this->actingAs($admin)->getJson('/admin/workspaces?q=' . urlencode('100%'))
        ->assertSuccessful()->json();

    expect($wildcard['meta']['total'])->toBe(1)
        ->and($wildcard['data'][0]['name'])->toBe('100% legit')
        ->and($underscore['meta']['total'])->toBe(0)
        ->and($literal['meta']['total'])->toBe(1);
});

it('does not treat the escape character itself as a wildcard', function () {
    $admin = workspaceAdmin();
    makeWorkspace('Bang! workspace');
    makeWorkspace('Quiet workspace');

    $payload = $this->actingAs($admin)->getJson('/admin/workspaces?q=' . urlencode('!'))
        ->assertSuccessful()->json();

    expect($payload['meta']['total'])->toBe(1)
        ->and($payload['data'][0]['name'])->toBe('Bang! workspace');
});

it('searches case-insensitively on postgres, where LIKE is not', function () {
    // Postgres' `LIKE` is case-sensitive; SQLite's is not, for ASCII. So an
    // operator pasting `Acme Corp` out of a ticket got nothing back in
    // production while every behavioural test here passed — the test driver
    // cannot show the difference. This asserts on the generated SQL instead.
    //
    // The probe connection is never opened: the driver name comes from config,
    // and `toSql()` needs a grammar, not a live PDO handle.
    Config::set('database.connections.pgsql_probe', array_merge(
        Config::get('database.connections.pgsql', []),
        ['driver' => 'pgsql', 'database' => 'probe', 'host' => '127.0.0.1', 'username' => 'probe', 'password' => 'probe']
    ));

    $applySearch = new ReflectionMethod(WorkspaceController::class, 'applySearch');
    $sqlFor = function (?string $connection) use ($applySearch) {
        $query = Workspace::on($connection)->newQuery();
        $applySearch->invoke(new WorkspaceController(), $query, 'Acme');

        return $query->toSql();
    };

    $postgres = $sqlFor('pgsql_probe');
    $default = $sqlFor(null);

    // All four searchable columns, including the two inside the member
    // subquery — a column left on `like` would be invisible on SQLite and
    // case-sensitive in production, which is exactly how this got shipped.
    expect(substr_count($postgres, "ilike ? escape '!'"))->toBe(4)
        ->and($postgres)->toContain('workspaces.name ilike')
        ->and($postgres)->toContain('workspaces.icon ilike')
        ->and($postgres)->toContain('users.email ilike')
        ->and($postgres)->toContain('users.name ilike');

    // Guards the next column somebody adds: nothing on postgres may be left on
    // the case-sensitive operator. `(?<!i)` is what keeps `ilike` from matching.
    expect(preg_match('/(?<!i)like /', $postgres))->toBe(0);

    // The wildcard escaping has to survive the switch, and a driver without
    // ILIKE must not be handed one.
    expect(preg_match_all("/(?<!i)like \\? escape '!'/", $default))->toBe(4)
        ->and($default)->not->toContain('ilike');
});

it('searches the workspace icon, its id and its members', function () {
    $admin = workspaceAdmin();
    $target = makeWorkspace('Icon holder', ['icon' => '🚀']);
    makeWorkspace('Other holder', ['icon' => '📋']);
    $member = User::factory()->create(['email' => 'findable@example.com', 'name' => 'Findable Person']);
    attachMember($target, $member, 'admin');

    $byIcon = $this->actingAs($admin)->getJson('/admin/workspaces?q=' . urlencode('🚀'))
        ->assertSuccessful()->json();
    $byId = $this->actingAs($admin)->getJson('/admin/workspaces?q=' . $target->id)
        ->assertSuccessful()->json();
    $byMember = $this->actingAs($admin)->getJson('/admin/workspaces?q=findable@example.com')
        ->assertSuccessful()->json();

    expect(collect($byIcon['data'])->pluck('id'))->toContain($target->id)
        ->and(collect($byIcon['data'])->pluck('id'))->toHaveCount(1)
        ->and(collect($byId['data'])->pluck('id'))->toContain($target->id)
        ->and(collect($byMember['data'])->pluck('id'))->toContain($target->id);
});

it('segments workspaces by usage, size and ownership', function () {
    $admin = workspaceAdmin();
    $owner = User::factory()->create();

    $emptySolo = makeWorkspace('Empty solo');
    attachMember($emptySolo, $owner, 'admin');

    $activeTeam = makeWorkspace('Active team');
    attachMember($activeTeam, $owner, 'admin');
    attachMember($activeTeam, User::factory()->create());
    addForms($activeTeam, $owner, 2);

    $unowned = makeWorkspace('Unowned');
    attachMember($unowned, User::factory()->create());

    $names = fn (string $query) => collect($this->actingAs($admin)
        ->getJson('/admin/workspaces?per_page=100&' . $query)
        ->assertSuccessful()
        ->json('data'))->pluck('name');

    expect($names('usage=empty'))->toContain('Empty solo', 'Unowned')->not->toContain('Active team')
        ->and($names('usage=active'))->toContain('Active team')->not->toContain('Empty solo')
        ->and($names('size=team'))->toContain('Active team')->not->toContain('Empty solo')
        ->and($names('size=solo'))->toContain('Empty solo', 'Unowned')->not->toContain('Active team')
        ->and($names('owner=unowned'))->toContain('Unowned')->not->toContain('Active team')
        ->and($names('owner=assigned'))->toContain('Active team')->not->toContain('Unowned');
});

it('keeps meta.total consistent with the rows a plan filter actually returns', function () {
    config(['pricing.test.pro.product_id' => 'prod_test_pro']);
    $admin = workspaceAdmin();

    $paying = User::factory()->create();
    $subscription = $paying->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => Str::random(),
        'status' => 'active',
        'quantity' => 1,
    ]);

    $pro = makeWorkspace('Pro account');
    attachMember($pro, $paying, 'admin');

    $free = makeWorkspace('Free account');
    attachMember($free, User::factory()->create(), 'admin');

    $proPayload = $this->actingAs($admin)->getJson('/admin/workspaces?plan=pro&per_page=100')
        ->assertSuccessful()->json();
    $freePayload = $this->actingAs($admin)->getJson('/admin/workspaces?plan=free&per_page=100')
        ->assertSuccessful()->json();

    expect($proPayload['meta']['total'])->toBe(count($proPayload['data']))
        ->and(collect($proPayload['data'])->pluck('name')->all())->toBe(['Pro account'])
        ->and(collect($freePayload['data'])->pluck('name'))->toContain('Free account')
        ->and(collect($freePayload['data'])->pluck('name'))->not->toContain('Pro account')
        ->and($freePayload['meta']['total'])->toBe(count($freePayload['data']));
});

it('does not answer a lower tier for a higher-tier workspace', function () {
    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.basic.product_id' => 'prod_test_basic',
    ]);
    $admin = workspaceAdmin();

    $paying = User::factory()->create();
    $subscription = $paying->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => Str::random(),
        'status' => 'active',
        'quantity' => 1,
    ]);

    $pro = makeWorkspace('Pro only');
    attachMember($pro, $paying, 'admin');

    $basic = collect($this->actingAs($admin)->getJson('/admin/workspaces?plan=basic&per_page=100')
        ->assertSuccessful()->json('data'))->pluck('name');

    expect($basic)->not->toContain('Pro only');
});

it('sorts by member count in both directions with a tie-breaker that follows the direction', function () {
    $admin = workspaceAdmin();
    $owner = User::factory()->create();

    // Three workspaces tied at one member, created in a known id order.
    $first = makeWorkspace('Tie A');
    $second = makeWorkspace('Tie B');
    $third = makeWorkspace('Tie C');
    foreach ([$first, $second, $third] as $workspace) {
        attachMember($workspace, $owner, 'admin');
    }

    $crowded = makeWorkspace('Crowded');
    attachMember($crowded, $owner, 'admin');
    attachMember($crowded, User::factory()->create());

    $desc = collect($this->actingAs($admin)->getJson('/admin/workspaces?sort=members&per_page=100')
        ->assertSuccessful()->json('data'))->pluck('id');
    $asc = collect($this->actingAs($admin)->getJson('/admin/workspaces?sort=members_asc&per_page=100')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($desc->first())->toBe($crowded->id)
        ->and($asc->last())->toBe($crowded->id)
        // Ties resolve newest-first under desc and oldest-first under asc.
        ->and($desc->search($third->id))->toBeLessThan($desc->search($first->id))
        ->and($asc->search($first->id))->toBeLessThan($asc->search($third->id));
});

it('orders by most recent form and pushes never-used workspaces last', function () {
    $admin = workspaceAdmin();
    $owner = User::factory()->create();

    $stale = makeWorkspace('Stale');
    attachMember($stale, $owner, 'admin');
    addForms($stale, $owner, 1);
    Form::where('workspace_id', $stale->id)->update(['created_at' => now()->subYear()]);

    $fresh = makeWorkspace('Fresh');
    attachMember($fresh, $owner, 'admin');
    addForms($fresh, $owner, 1);

    $never = makeWorkspace('Never');
    attachMember($never, $owner, 'admin');

    $names = collect($this->actingAs($admin)->getJson('/admin/workspaces?sort=last_form&per_page=100')
        ->assertSuccessful()->json('data'))->pluck('name');

    expect($names->search('Fresh'))->toBeLessThan($names->search('Stale'))
        ->and($names->search('Stale'))->toBeLessThan($names->search('Never'));
});

it('caps the embedded owners but still reports how many there are', function () {
    $admin = workspaceAdmin();
    $workspace = makeWorkspace('Many admins');
    for ($i = 0; $i < 5; $i++) {
        attachMember($workspace, User::factory()->create(), 'admin');
    }

    $row = collect($this->actingAs($admin)->getJson('/admin/workspaces?q=Many+admins')
        ->assertSuccessful()->json('data'))->firstWhere('id', $workspace->id);

    expect($row['owners'])->toHaveCount(3)
        ->and($row['owners_count'])->toBe(5);
});

it('renders a workspace whose only admin was removed', function () {
    $admin = workspaceAdmin();
    $workspace = makeWorkspace('Orphaned');
    attachMember($workspace, User::factory()->create());

    $row = collect($this->actingAs($admin)->getJson('/admin/workspaces?q=Orphaned')
        ->assertSuccessful()->json('data'))->firstWhere('id', $workspace->id);

    expect($row['owners'])->toBe([])
        ->and($row['owners_count'])->toBe(0)
        ->and($row['members_count'])->toBe(1);
});

it('pages without dropping or repeating a workspace', function () {
    $admin = workspaceAdmin();
    for ($i = 0; $i < 7; $i++) {
        makeWorkspace('Paged ' . $i);
    }

    $first = collect($this->actingAs($admin)->getJson('/admin/workspaces?sort=name&per_page=4')
        ->assertSuccessful()->json('data'))->pluck('id');
    $second = collect($this->actingAs($admin)->getJson('/admin/workspaces?sort=name&per_page=4&page=2')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($first->intersect($second))->toBeEmpty()
        ->and($first->merge($second)->unique())->toHaveCount($first->count() + $second->count());
});

it('rejects unknown segment values', function (string $query) {
    $this->actingAs(workspaceAdmin())
        ->getJson('/admin/workspaces?' . $query)
        ->assertStatus(422);
})->with(['usage=deleted', 'size=huge', 'owner=nobody', 'plan=platinum']);

it('exposes one workspace with its members and forms', function () {
    $admin = workspaceAdmin();
    $workspace = makeWorkspace('Detailed');
    $owner = User::factory()->create(['name' => 'Owner Person']);
    $member = User::factory()->create(['name' => 'Plain Member']);
    // Attached member-first so the admin-first ordering is actually exercised.
    attachMember($workspace, $member);
    attachMember($workspace, $owner, 'admin');
    addForms($workspace, $owner, 2);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/workspaces/' . $workspace->id)
        ->assertSuccessful()
        ->json();

    expect($payload['members_count'])->toBe(2)
        ->and($payload['forms_count'])->toBe(2)
        ->and($payload['members'][0]['role'])->toBe('admin')
        ->and($payload['members'][0]['name'])->toBe('Owner Person')
        ->and($payload['members'][1]['role'])->toBe('user')
        ->and($payload['forms'])->toHaveCount(2)
        ->and($payload['forms'][0])->toHaveKeys(['id', 'slug', 'title', 'visibility', 'created_at']);
});

it('omits soft-deleted forms from the workspace detail', function () {
    $admin = workspaceAdmin();
    $workspace = makeWorkspace('Detail trash');
    $owner = User::factory()->create();
    attachMember($workspace, $owner, 'admin');
    addForms($workspace, $owner, 2);
    Form::where('workspace_id', $workspace->id)->first()->delete();

    $payload = $this->actingAs($admin)
        ->getJson('/admin/workspaces/' . $workspace->id)
        ->assertSuccessful()
        ->json();

    expect($payload['forms_count'])->toBe(1)
        ->and($payload['forms'])->toHaveCount(1);
});

it('guards the workspace detail behind the admin gate', function () {
    $workspace = makeWorkspace('Guarded');

    $this->getJson('/admin/workspaces/' . $workspace->id)->assertStatus(401);

    Config::set('opnform.admin_emails', ['ws-admin@example.com']);
    Config::set('opnform.moderator_emails', ['ws-admin@example.com', 'ws-mod@example.com']);
    $moderator = User::factory()->create(['email' => 'ws-mod@example.com']);

    $this->actingAs($moderator)
        ->getJson('/admin/workspaces/' . $workspace->id)
        ->assertStatus(403);
});

it('404s on an unknown workspace instead of leaking an error page', function () {
    $this->actingAs(workspaceAdmin())
        ->getJson('/admin/workspaces/999999')
        ->assertStatus(404);
});
