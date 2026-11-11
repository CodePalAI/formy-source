<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;

function auditAdmin(): User
{
    Config::set('opnform.admin_emails', ['audit-admin@example.com']);
    Config::set('opnform.moderator_emails', ['audit-admin@example.com']);

    return User::factory()->create([
        'email' => 'audit-admin@example.com',
        'name' => 'Audit Admin',
    ]);
}

/**
 * @param  array<string, mixed>  $attributes
 */
function auditRow(User $actor, array $attributes = []): AdminAuditLog
{
    $log = AdminAuditLog::create(array_merge([
        'actor_id' => $actor->id,
        'actor_role' => AdminAuditLog::ROLE_ADMIN,
        'action' => 'user.block',
        'status' => AdminAuditLog::STATUS_SUCCESS,
    ], collect($attributes)->except('created_at')->all()));

    if (isset($attributes['created_at'])) {
        // `created_at` is not fillable, so timestamps have to be forced after
        // the insert for the tests that need a specific instant.
        AdminAuditLog::withoutTimestamps(fn () => $log->forceFill([
            'created_at' => $attributes['created_at'],
        ])->save());
    }

    return $log->refresh();
}

/**
 * The single most likely correctness bug on an audit log: 120 rows written by a
 * seeder or a batch job share one second, `created_at DESC` alone leaves their
 * relative order undefined, and Postgres is free to answer differently per
 * query — so paging shows an operator the same row twice and silently skips
 * another. The tie-break on the primary key is what makes the ordering total.
 */
it('pages through rows that share a timestamp without dropping or repeating any', function (string $sort) {
    $admin = auditAdmin();
    $sameSecond = Carbon::parse('2026-03-04 10:00:00');

    for ($i = 0; $i < 25; $i++) {
        auditRow($admin, ['action' => 'tie.action', 'created_at' => $sameSecond]);
    }

    $seen = [];
    for ($page = 1; $page <= 5; $page++) {
        $ids = $this->actingAs($admin)
            ->getJson("/admin/audit-logs?per_page=5&sort={$sort}&page={$page}")
            ->assertSuccessful()
            ->json('data.*.id');

        $seen = array_merge($seen, $ids);
    }

    expect($seen)->toHaveCount(25)
        ->and(array_unique($seen))->toHaveCount(25);

    $expected = AdminAuditLog::query()->orderBy('id')->pluck('id')->all();
    if ($sort === 'newest') {
        $expected = array_reverse($expected);
    }

    expect($seen)->toBe($expected);
})->with(['newest', 'oldest']);

it('caps per_page so an unbounded page size cannot be requested', function () {
    $admin = auditAdmin();

    $this->actingAs($admin)
        ->getJson('/admin/audit-logs?per_page=' . (\App\Http\Controllers\Admin\Backoffice\AuditLogController::PER_PAGE_MAX + 1))
        ->assertStatus(422);

    $this->actingAs($admin)
        ->getJson('/admin/audit-logs?per_page=' . \App\Http\Controllers\Admin\Backoffice\AuditLogController::PER_PAGE_MAX)
        ->assertSuccessful();
});

it('is read only — the log cannot be edited or deleted through the API', function (string $method) {
    $admin = auditAdmin();
    $log = auditRow($admin);

    $this->actingAs($admin)
        ->json($method, '/admin/audit-logs')
        ->assertStatus(405);

    $this->actingAs($admin)
        ->json($method, '/admin/audit-logs/' . $log->id)
        ->assertStatus(404);

    expect(AdminAuditLog::query()->whereKey($log->id)->exists())->toBeTrue();
})->with(['POST', 'PUT', 'PATCH', 'DELETE']);

it('narrows by date range across the whole table, not just the current page', function () {
    $admin = auditAdmin();

    foreach (range(1, 6) as $day) {
        auditRow($admin, [
            'action' => 'day.' . $day,
            'created_at' => Carbon::parse('2026-03-0' . $day . ' 12:00:00'),
        ]);
    }

    $payload = $this->actingAs($admin)
        ->getJson('/admin/audit-logs?from=2026-03-02&to=2026-03-04&per_page=1&sort=oldest')
        ->assertSuccessful()
        ->json();

    expect($payload['meta']['total'])->toBe(3)
        ->and($payload['data'][0]['action'])->toBe('day.2');

    // Paging inside the range must stay inside it.
    $lastPage = $this->actingAs($admin)
        ->getJson('/admin/audit-logs?from=2026-03-02&to=2026-03-04&per_page=1&sort=oldest&page=3')
        ->assertSuccessful()
        ->json('data.0.action');

    expect($lastPage)->toBe('day.4');
});

it('treats a bare date as the whole day and an explicit offset at face value', function () {
    $admin = auditAdmin();

    // 22:30 UTC on the 3rd is already the 4th in Asia/Jerusalem (+03:00).
    auditRow($admin, ['action' => 'late.night', 'created_at' => Carbon::parse('2026-03-03 22:30:00')]);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs?from=2026-03-03&to=2026-03-03')->json('meta.total'))
        ->toBe(1);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs?' . http_build_query([
        'from' => '2026-03-04T00:00:00+03:00',
    ]))->json('meta.total'))->toBe(1);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs?' . http_build_query([
        'to' => '2026-03-03T23:59:59+03:00',
    ]))->json('meta.total'))->toBe(0);
});

it('rejects an inverted date range instead of silently returning nothing', function () {
    $admin = auditAdmin();

    $this->actingAs($admin)
        ->getJson('/admin/audit-logs?from=2026-03-04&to=2026-03-01')
        ->assertStatus(422)
        ->assertJsonValidationErrors('to');
});

it('composes actor, action, status and date filters', function () {
    $admin = auditAdmin();
    $other = User::factory()->create(['email' => 'other-admin@example.com', 'name' => 'Other']);

    auditRow($admin, ['action' => 'user.block', 'status' => AdminAuditLog::STATUS_FAILURE, 'created_at' => Carbon::parse('2026-03-02 09:00:00')]);
    auditRow($admin, ['action' => 'user.block', 'status' => AdminAuditLog::STATUS_SUCCESS, 'created_at' => Carbon::parse('2026-03-02 09:00:00')]);
    auditRow($admin, ['action' => 'user.unblock', 'status' => AdminAuditLog::STATUS_FAILURE, 'created_at' => Carbon::parse('2026-03-02 09:00:00')]);
    auditRow($admin, ['action' => 'user.block', 'status' => AdminAuditLog::STATUS_FAILURE, 'created_at' => Carbon::parse('2026-01-01 09:00:00')]);
    auditRow($other, ['action' => 'user.block', 'status' => AdminAuditLog::STATUS_FAILURE, 'created_at' => Carbon::parse('2026-03-02 09:00:00')]);

    $total = $this->actingAs($admin)
        ->getJson('/admin/audit-logs?' . http_build_query([
            'actor_id' => $admin->id,
            'action' => 'user.block',
            'status' => AdminAuditLog::STATUS_FAILURE,
            'from' => '2026-03-01',
            'to' => '2026-03-31',
        ]))
        ->assertSuccessful()
        ->json('meta.total');

    expect($total)->toBe(1);
});

it('filters by actor role', function () {
    $admin = auditAdmin();

    auditRow($admin, ['actor_role' => AdminAuditLog::ROLE_ADMIN]);
    auditRow($admin, ['actor_role' => AdminAuditLog::ROLE_MODERATOR]);
    auditRow($admin, ['actor_role' => AdminAuditLog::ROLE_MODERATOR]);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs?actor_role=moderator')->json('meta.total'))->toBe(2);
    expect($this->actingAs($admin)->getJson('/admin/audit-logs?actor_role=admin')->json('meta.total'))->toBe(1);
    expect($this->actingAs($admin)->getJson('/admin/audit-logs?actor_role=all')->json('meta.total'))->toBe(3);
});

/**
 * `target_type` is written three different ways depending on which call style
 * the logger was handed, so a filter that matched the literal string found a
 * third of the rows about a user and read as "nothing happened here".
 */
it('matches every spelling of a target type', function (string $filter) {
    $admin = auditAdmin();
    $subject = User::factory()->create();

    auditRow($admin, ['target_type' => 'user', 'target_id' => (string) $subject->id]);
    auditRow($admin, ['target_type' => 'User', 'target_id' => (string) $subject->id]);
    auditRow($admin, ['target_type' => User::class, 'target_id' => (string) $subject->id]);
    auditRow($admin, ['target_type' => 'Workspace', 'target_id' => '1']);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs?target_type=' . urlencode($filter))->json('meta.total'))
        ->toBe(3);
})->with(['user', 'User', 'App\\Models\\User']);

it('answers "who touched this account" with target type and id together', function () {
    $admin = auditAdmin();

    auditRow($admin, ['target_type' => 'User', 'target_id' => '42']);
    auditRow($admin, ['target_type' => 'User', 'target_id' => '43']);
    auditRow($admin, ['target_type' => 'Workspace', 'target_id' => '42']);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs?target_type=user&target_id=42')->json('meta.total'))
        ->toBe(1);
});

/**
 * The users tab deep-links into this endpoint. It knows the model as `User` and
 * it may send either half of the pair, so both halves have to stand on their
 * own and the pair has to compose with everything else on the screen.
 */
it('serves a deep link by target from another tab', function () {
    $admin = auditAdmin();
    $moderator = User::factory()->create(['name' => 'Dana Levi']);

    auditRow($admin, ['target_type' => 'User', 'target_id' => '42', 'action' => 'user.block']);
    auditRow($moderator, [
        'actor_role' => AdminAuditLog::ROLE_MODERATOR,
        'target_type' => User::class,
        'target_id' => '42',
        'action' => 'user.export',
        'status' => AdminAuditLog::STATUS_FAILURE,
    ]);
    auditRow($admin, ['target_type' => 'user', 'target_id' => '43']);
    auditRow($admin, ['target_type' => 'Workspace', 'target_id' => '42']);
    auditRow($admin, ['target_type' => null, 'target_id' => null]);

    $total = fn (string $query) => $this->actingAs($admin)
        ->getJson('/admin/audit-logs?' . $query)
        ->assertSuccessful()
        ->json('meta.total');

    // The whole pair, spelled the way a model-aware caller would spell it.
    expect($total('target_type=User&target_id=42'))->toBe(2)
        // Either half alone is a real question, not a broken link.
        ->and($total('target_type=User'))->toBe(3)
        ->and($total('target_id=42'))->toBe(3)
        // And it narrows further alongside every other filter.
        ->and($total('target_type=User&target_id=42&status=failure'))->toBe(1)
        ->and($total('target_type=User&target_id=42&actor_role=moderator'))->toBe(1)
        ->and($total('target_type=User&target_id=42&action=user.block'))->toBe(1)
        ->and($total('target_type=User&target_id=42&q=dana'))->toBe(1)
        ->and($total('target_type=User&target_id=42&from=' . now()->addDay()->toDateString()))->toBe(0);
});

it('treats a target id as a value, never as a pattern or a way in', function () {
    $admin = auditAdmin();

    auditRow($admin, ['target_type' => 'User', 'target_id' => '42']);
    auditRow($admin, ['target_type' => 'User', 'target_id' => '7']);

    $get = fn (string $value) => $this->actingAs($admin)
        ->getJson('/admin/audit-logs?target_id=' . urlencode($value));

    // A wildcard is matched literally, so a linked-in `%` cannot widen the log
    // back out to everything while still claiming to be scoped.
    expect($get('%')->assertSuccessful()->json('meta.total'))->toBe(0)
        ->and($get('4')->json('meta.total'))->toBe(0)
        ->and($get("42' OR '1'='1")->json('meta.total'))->toBe(0)
        // Whitespace from a hand-edited URL still finds the entity.
        ->and($get(' 42 ')->json('meta.total'))->toBe(1);

    // And it is bounded, because it arrives from the address bar.
    $this->actingAs($admin)
        ->getJson('/admin/audit-logs?target_id=' . str_repeat('9', 65))
        ->assertStatus(422);

    $this->actingAs($admin)
        ->getJson('/admin/audit-logs?target_type=' . str_repeat('x', 65))
        ->assertStatus(422);
});

it('searches case-insensitively, by actor and by IP, without treating wildcards as syntax', function () {
    $admin = auditAdmin();
    $mod = User::factory()->create(['name' => 'Dana Levi', 'email' => 'Dana@Example.com']);

    auditRow($admin, ['action' => 'user.export', 'ip' => '10.1.2.3']);
    auditRow($mod, ['action' => 'form.unpublish', 'summary' => 'Unpublished by request']);
    auditRow($admin, ['action' => 'user.block']);

    $search = fn (string $q) => $this->actingAs($admin)
        ->getJson('/admin/audit-logs?q=' . urlencode($q))
        ->assertSuccessful()
        ->json('meta.total');

    expect($search('USER.EXPORT'))->toBe(1)
        ->and($search('dana@example.com'))->toBe(1)
        ->and($search('dana levi'))->toBe(1)
        ->and($search('10.1.2.3'))->toBe(1)
        ->and($search('unpublished by request'))->toBe(1)
        // A bare `%` is a LIKE wildcard; unescaped it would match every row.
        ->and($search('%'))->toBe(0);
});

it('resolves targets to a label and reports the ones that are gone', function () {
    $admin = auditAdmin();
    $subject = User::factory()->create(['name' => 'Dana Levi']);
    $workspace = Workspace::factory()->create(['name' => 'Acme']);

    auditRow($admin, ['action' => 'a.user', 'target_type' => 'User', 'target_id' => (string) $subject->id]);
    auditRow($admin, ['action' => 'b.workspace', 'target_type' => 'Workspace', 'target_id' => (string) $workspace->id]);
    auditRow($admin, ['action' => 'c.gone', 'target_type' => 'User', 'target_id' => '99999999']);
    auditRow($admin, ['action' => 'd.unknown', 'target_type' => 'Transaction', 'target_id' => 'txn_123']);
    auditRow($admin, ['action' => 'e.none']);

    $rows = collect($this->actingAs($admin)
        ->getJson('/admin/audit-logs?sort=action')
        ->assertSuccessful()
        ->json('data'))
        ->keyBy('action');

    expect($rows['a.user']['target'])->toMatchArray([
        'type' => 'user',
        'label' => 'Dana Levi',
        'state' => 'found',
        'trashed' => false,
    ]);
    expect($rows['a.user']['target']['reference'])->toBe($subject->email);
    expect($rows['b.workspace']['target'])->toMatchArray(['type' => 'workspace', 'label' => 'Acme', 'state' => 'found']);
    expect($rows['c.gone']['target'])->toMatchArray(['type' => 'user', 'label' => null, 'state' => 'missing']);
    // Never claim a row we cannot resolve was deleted.
    expect($rows['d.unknown']['target'])->toMatchArray(['type' => 'transaction', 'label' => null, 'state' => 'unknown']);
    expect($rows['e.none']['target'])->toBeNull();
});

it('reports a soft-deleted form as still resolvable but trashed', function () {
    $admin = auditAdmin();
    $workspace = Workspace::factory()->create();
    $form = Form::factory()->create([
        'title' => 'Cancelled intake',
        'workspace_id' => $workspace->id,
        'creator_id' => $admin->id,
        'properties' => [],
    ]);
    $form->delete();

    auditRow($admin, ['action' => 'form.trash', 'target_type' => 'Form', 'target_id' => (string) $form->id]);

    $target = $this->actingAs($admin)
        ->getJson('/admin/audit-logs?action=form.trash')
        ->assertSuccessful()
        ->json('data.0.target');

    expect($target)->toMatchArray([
        'type' => 'form',
        'label' => 'Cancelled intake',
        'state' => 'found',
        'trashed' => true,
    ]);
});

/**
 * Resolution has to be batched. One query per row would be invisible on the
 * 25 rows a test creates and a disaster on the 200-row page the endpoint allows.
 *
 * The assertion is that the query count does not move with the page size,
 * rather than that it sits under some number. A fixed ceiling measures the
 * endpoint's constant overhead — the facet vocabularies, the stats aggregate —
 * which grows legitimately every time the console learns a new filter, so it
 * has to be raised for changes that are not regressions and says nothing about
 * the property actually worth protecting. Comparing two page sizes isolates the
 * per-row cost exactly: if anything is resolved one row at a time, an eightfold
 * page grows the count and this fails, whatever the constant happens to be.
 */
it('resolves a whole page of targets without an N+1', function () {
    $admin = auditAdmin();
    $workspace = Workspace::factory()->create();
    $users = User::factory()->count(20)->create();

    foreach ($users as $user) {
        auditRow($admin, ['target_type' => 'User', 'target_id' => (string) $user->id]);
        auditRow($admin, ['target_type' => 'Workspace', 'target_id' => (string) $workspace->id]);
    }

    // Warm the facet cache first. It is keyed by the table's max id, so with no
    // rows written between the two measurements below both see a hit — leaving
    // page size as the only difference between them.
    $this->actingAs($admin)->getJson('/admin/audit-logs?per_page=5')->assertSuccessful();

    $measure = function (int $perPage) use ($admin): int {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->actingAs($admin)->getJson("/admin/audit-logs?per_page={$perPage}")->assertSuccessful();
        $count = count(DB::getQueryLog());
        DB::disableQueryLog();

        return $count;
    };

    $small = $measure(5);
    $large = $measure(40);

    expect($large)->toBe($small)
        // A guard against the whole thing being trivially satisfied by an
        // endpoint that stopped resolving targets at all.
        ->and($small)->toBeGreaterThan(0);
});

it('keeps the caller note off the Hebrew table but still reachable', function () {
    $admin = auditAdmin();

    auditRow($admin, ['action' => 'user.block', 'summary' => 'Blocked for spam']);
    auditRow($admin, ['action' => 'user.block']);
    auditRow($admin, ['action' => 'never.translated.action']);
    auditRow($admin, ['action' => 'user.block', 'status' => AdminAuditLog::STATUS_FAILURE, 'summary' => 'Cannot block an admin']);

    $rows = collect($this->actingAs($admin)
        ->getJson('/admin/audit-logs?sort=oldest')
        ->assertSuccessful()
        ->json('data'));

    // `trans('…actions.user.block')` walks the dot as nesting and never finds
    // this line, so the resource has to index the group as an array. Before
    // that fix every row fell through to one generic sentence.
    expect($rows[1]['summary'])->toBe(trans('messages.admin.audit.actions')['user.block'])
        ->and($rows[1]['summary'])->not->toContain('messages.admin')
        // English caller notes never reach the table column …
        ->and($rows[0]['summary'])->toBe($rows[1]['summary'])
        // … but are still readable on the detail panel.
        ->and($rows[0]['detail'])->toBe('Blocked for spam')
        ->and($rows[1]['detail'])->toBeNull()
        // An action with no sentence of its own says nothing rather than
        // repeating a placeholder on every row of the log.
        ->and($rows[2]['summary'])->toBeNull()
        // And a failure is never described with the success sentence.
        ->and($rows[3]['summary'])->toBeNull()
        ->and($rows[3]['detail'])->toBe('Cannot block an admin');
});

it('publishes the filter vocabulary actually present in the log', function () {
    $admin = auditAdmin();
    $mod = User::factory()->create(['name' => 'Mod', 'email' => 'mod-facets@example.com']);

    auditRow($admin, ['action' => 'zeta.action', 'target_type' => 'App\\Models\\User', 'target_id' => '1']);
    auditRow($mod, ['action' => 'alpha.action', 'target_type' => 'Workspace', 'target_id' => '1']);
    auditRow($mod, ['action' => 'alpha.action']);

    $facets = $this->actingAs($admin)
        ->getJson('/admin/audit-logs')
        ->assertSuccessful()
        ->json('meta.facets');

    expect($facets['actions'])->toBe(['alpha.action', 'zeta.action'])
        ->and($facets['target_types'])->toBe(['user', 'workspace'])
        ->and(collect($facets['actors'])->pluck('email')->sort()->values()->all())
        ->toBe(['audit-admin@example.com', 'mod-facets@example.com']);
});

/**
 * The facet lists are cached on a flat TTL rather than on `max(id)`.
 *
 * They used to be keyed on the highest row id, so a new row invalidated them
 * immediately. That was affordable while only admins wrote here; it stopped
 * being affordable when page views joined, because the key then changed on
 * essentially every request and each miss ran six `DISTINCT` scans over the
 * biggest table we have. Staleness in a filter dropdown is the cheapest thing
 * on that screen to give up, so this asserts the cache actually holds — the
 * bug being guarded against is the cache silently never hitting.
 */
it('serves the facet vocabulary from cache rather than rescanning per request', function () {
    $admin = auditAdmin();
    auditRow($admin, ['action' => 'first.action']);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs')->json('meta.facets.actions'))
        ->toBe(['first.action']);

    auditRow($admin, ['action' => 'second.action']);

    expect($this->actingAs($admin)->getJson('/admin/audit-logs')->json('meta.facets.actions'))
        ->toBe(['first.action']);

    Cache::forget('backoffice:audit:facets:v3');

    expect($this->actingAs($admin)->getJson('/admin/audit-logs')->json('meta.facets.actions'))
        ->toBe(['first.action', 'second.action']);
});

it('rejects filter values outside the supported set', function (string $query) {
    $admin = auditAdmin();

    $this->actingAs($admin)
        ->getJson('/admin/audit-logs?' . $query)
        ->assertStatus(422);
})->with([
    'status=failed',
    'actor_role=owner',
    'from=not-a-date',
    'per_page=0',
    'actor_id=-1',
    'sort=created_at',
]);
