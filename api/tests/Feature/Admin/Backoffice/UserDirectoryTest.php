<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\UserDirectoryFilters;
use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Laragear\TwoFactor\Models\TwoFactorAuthentication;

beforeEach(function () {
    config([
        'opnform.admin_emails' => [
            'directory-admin@example.test',
            'directory-overlap@example.test',
            'directory-admin@example.test',
            'missing-admin@example.test',
        ],
        'opnform.moderator_emails' => [
            'directory-overlap@example.test',
            'directory-moderator@example.test',
            'missing-moderator@example.test',
        ],
        'feature-flags.enabled' => true,
    ]);

    $this->freezeTime();
});

function userDirectoryAdmin(): User
{
    return test()->createUser([
        'email' => 'directory-admin@example.test',
        'name' => 'Directory Admin',
        'created_at' => now()->subDays(30),
    ]);
}

function userDirectoryList(array $filters = []): TestResponse
{
    return test()->getJson('/admin/users?' . http_build_query(['per_page' => 100, ...$filters]))
        ->assertOk();
}

it('returns global summary counts that reconcile with the matching list cohorts', function () {
    $admin = userDirectoryAdmin();
    $this->createUser([
        'email' => 'directory-overlap@example.test',
        'created_at' => now()->subDays(8),
        'email_verified_at' => null,
        'blocked_at' => now(),
    ]);
    $this->createUser([
        'email' => 'directory-moderator@example.test',
        'created_at' => now()->subDays(2),
    ]);
    $this->createUser(['created_at' => now()->subDay(), 'email_verified_at' => null]);
    $this->createUser(['created_at' => now()->subDays(20), 'blocked_at' => now()]);
    $builder = $this->createUser(['created_at' => now()->subDays(7)]);
    $this->createForm($builder, $this->createUserWorkspace($builder));
    $paying = $this->createUserOnTier('pro', $this->createUser(['created_at' => now()->subDays(7)->subSecond()]));
    $this->createForm($paying, $this->createUserWorkspace($paying));
    // A cardless trial and a staff gift both render a paid tier, and neither
    // is paying.
    $trialing = $this->createUser(['created_at' => now()->subDays(10)]);
    $this->startSignatureTrial($trialing);
    $gifted = $this->createUser(['created_at' => now()->subDays(10)]);
    app(\App\Service\Admin\AdminSubscriptionService::class)->grantTier($gifted, 'pro', 30);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users/summary?q=no-match&status=active&role=user&per_page=1&page=9')
        ->assertOk()
        ->json();

    expect($payload)->toBe([
        'total' => 9,
        'new_7d' => 3,
        'unverified' => 2,
        'without_forms' => 6,
        'trials' => 1,
        'paying' => 1,
        'available_feature_flags' => FeatureFlags::knownKeys(),
        'generated_at' => now()->toIso8601String(),
    ]);

    foreach ([
        'total' => [],
        'new_7d' => ['signup' => '7d'],
        'unverified' => ['status' => 'unverified'],
        'without_forms' => ['usage' => 'without_forms'],
        'trials' => ['plan' => 'trial'],
        'paying' => ['plan' => 'subscribed'],
    ] as $key => $filters) {
        expect($payload[$key])->toBeInt()->toBe(userDirectoryList($filters)->json('meta.total'));
    }
});

it('refreshes global counts immediately after account state and configuration change', function () {
    $admin = userDirectoryAdmin();
    $target = $this->createUser(['email_verified_at' => null]);
    $this->actingAs($admin);

    $first = $this->getJson('/admin/users/summary')->assertOk()->json();
    expect($first)->toMatchArray([
        'total' => 2, 'new_7d' => 1, 'unverified' => 1, 'without_forms' => 2, 'trials' => 0, 'paying' => 0,
    ]);

    $target->update(['email_verified_at' => now(), 'blocked_at' => now()]);
    $this->createUserOnTier('pro', $target);
    $this->createForm($target, $this->createUserWorkspace($target));
    $this->createUser();
    $this->travel(5)->seconds();

    $second = $this->getJson('/admin/users/summary')->assertOk()->json();
    expect($second)->toMatchArray([
        'total' => 3, 'new_7d' => 2, 'unverified' => 0, 'without_forms' => 2, 'paying' => 1,
    ]);
    expect($second['generated_at'])->not->toBe($first['generated_at']);
});

it('counts a growing user population with fixed aggregate queries and no model hydration', function () {
    $this->actingAs(userDirectoryAdmin());
    $this->getJson('/admin/users/summary')->assertOk();
    $queries = [];
    $hydratedUsers = 0;

    DB::listen(function (QueryExecuted $query) use (&$queries): void {
        $queries[] = strtolower($query->sql);
    });
    Event::listen('eloquent.retrieved: ' . User::class, function () use (&$hydratedUsers): void {
        $hydratedUsers++;
    });

    $this->getJson('/admin/users/summary')->assertOk()->assertJsonPath('total', 1);
    $smallQueryCount = count($queries);

    User::factory()->count(30)->create();
    $queries = [];
    $hydratedUsers = 0;

    $this->getJson('/admin/users/summary')->assertOk()->assertJsonPath('total', 31);

    expect($queries)->toHaveCount($smallQueryCount);
    expect(count($queries))->toBeLessThanOrEqual(7);
    expect(collect($queries)->filter(fn (string $sql) => str_contains($sql, 'count(*) as aggregate')))->toHaveCount(6);
    expect($hydratedUsers)->toBe(0);
});

it('keeps the new directory reads admin-only', function (?string $email, int $status) {
    $target = $this->createUser();
    if ($email !== null) {
        $this->actingAs($this->createUser(['email' => $email]));
    }

    $this->getJson('/admin/users/summary')->assertStatus($status);
    $this->getJson('/admin/users/' . $target->id)->assertStatus($status);
})->with([
    'guest' => [null, 401],
    'ordinary user' => ['directory-member@example.test', 403],
    'moderator only' => ['directory-moderator@example.test', 403],
]);

it('returns a normal not found response for missing or nonnumeric user details', function (string $identifier) {
    $this->actingAs(userDirectoryAdmin())
        ->getJson('/admin/users/' . $identifier)
        ->assertNotFound();
})->with([
    'missing id' => '999999999',
    'email is not an id' => 'directory-admin@example.test',
    'negative id' => '-1',
    'fractional id' => '1.5',
]);

it('shares the existing admin read budget between the list, summary and detail', function () {
    config(['app.env' => 'production', 'formy.throttle.admin_per_minute' => 3]);
    Queue::fake();
    $this->withMiddleware(ThrottleRequests::class);
    $admin = userDirectoryAdmin();
    $this->actingAs($admin);

    foreach (['/admin/users', '/admin/users/summary', '/admin/users/' . $admin->id] as $index => $path) {
        $this->getJson($path)
            ->assertOk()
            ->assertHeader('X-RateLimit-Limit', '3')
            ->assertHeader('X-RateLimit-Remaining', (string) (2 - $index));
    }

    $this->getJson('/admin/users/summary')->assertStatus(429);
});

it('partitions exact configured roles without double counting overlapping privileges', function () {
    $admin = userDirectoryAdmin();
    $overlap = $this->createUser(['email' => 'directory-overlap@example.test']);
    $moderator = $this->createUser(['email' => 'directory-moderator@example.test']);
    $member = $this->createUser(['email' => 'directory-member@example.test']);
    $differentCase = $this->createUser(['email' => 'DIRECTORY-MODERATOR@example.test']);
    $lookalike = $this->createUser(['email' => 'not-directory-admin@example.test']);
    $this->actingAs($admin);

    foreach ([
        'admin' => [$admin->id, $overlap->id],
        'moderator' => [$moderator->id],
        'user' => [$member->id, $differentCase->id, $lookalike->id],
        'staff' => [$admin->id, $overlap->id, $moderator->id],
        'all' => [$admin->id, $overlap->id, $moderator->id, $member->id, $differentCase->id, $lookalike->id],
    ] as $role => $ids) {
        $response = userDirectoryList(['role' => $role]);
        expect(collect($response->json('data'))->pluck('id')->all())->toEqualCanonicalizing($ids);
        expect($response->json('meta.total'))->toBe(count($ids));
    }

    $users = collect([$admin, $overlap, $moderator, $member, $differentCase, $lookalike])->keyBy('id');
    foreach (userDirectoryList()->json('data') as $row) {
        expect($row['admin'])->toBe($users[$row['id']]->admin);
        expect($row['moderator'])->toBe($users[$row['id']]->moderator);
    }
});

it('handles empty configured privilege lists without changing the ordinary-user population', function () {
    User::factory()->count(2)->create();
    config(['opnform.admin_emails' => [], 'opnform.moderator_emails' => []]);

    foreach (['admin', 'moderator', 'staff'] as $role) {
        expect(UserDirectoryFilters::role(User::query(), $role)->count())->toBe(0);
    }
    expect(UserDirectoryFilters::role(User::query(), 'user')->count())->toBe(2);
});

it('distinguishes enabled two-factor authentication from unconfirmed, removed and absent setups', function () {
    $admin = userDirectoryAdmin();
    $enabled = $this->createUser();
    $unconfirmed = $this->createUser();
    $removed = $this->createUser();
    $absent = $this->createUser();

    TwoFactorAuthentication::factory()->for($enabled, 'authenticatable')->create(['enabled_at' => now()]);
    TwoFactorAuthentication::factory()->for($unconfirmed, 'authenticatable')->create(['enabled_at' => null]);
    $removed->createTwoFactorAuth();
    $removed->enableTwoFactorAuth();
    $removed->disableTwoFactorAuth();
    // An unrelated morph with the same id must not enable this user's 2FA.
    TwoFactorAuthentication::factory()->create([
        'authenticatable_id' => $absent->id,
        'authenticatable_type' => Workspace::class,
        'enabled_at' => now(),
    ]);
    $this->actingAs($admin);

    expect(collect(userDirectoryList(['two_factor' => 'enabled'])->json('data'))->pluck('id')->all())
        ->toBe([$enabled->id]);
    expect(collect(userDirectoryList(['two_factor' => 'disabled'])->json('data'))->pluck('id')->all())
        ->toEqualCanonicalizing([$admin->id, $unconfirmed->id, $removed->id, $absent->id]);

    $rows = userDirectoryList(['two_factor' => 'all'])->json('data');
    expect($rows)->toHaveCount(5);
    foreach ($rows as $row) {
        expect($row['two_factor_enabled'])->toBeBool()->toBe($row['id'] === $enabled->id);
    }
});

it('filters feature grants by enabled registry keys rather than historical rows', function () {
    $admin = userDirectoryAdmin();
    $morning = $this->createUser();
    $repeatable = $this->createUser();
    $both = $this->createUser();
    $disabled = $this->createUser();
    $legacy = $this->createUser();

    FeatureFlags::set($morning, 'morning_integration', true);
    FeatureFlags::set($repeatable, 'repeatable_groups', true);
    FeatureFlags::set($both, 'morning_integration', true);
    FeatureFlags::set($both, 'repeatable_groups', true);
    FeatureFlags::set($disabled, 'morning_integration', false);
    $legacy->featureFlags()->create(['flag' => 'retired_directory_flag', 'enabled' => true]);
    $both->featureFlags()->create(['flag' => 'retired_directory_flag', 'enabled' => true]);
    $this->actingAs($admin);

    foreach ([
        'morning_integration' => [$morning->id, $both->id],
        'repeatable_groups' => [$repeatable->id, $both->id],
        'any' => [$morning->id, $repeatable->id, $both->id],
        'all' => [$admin->id, $morning->id, $repeatable->id, $both->id, $disabled->id, $legacy->id],
    ] as $flag => $ids) {
        $response = userDirectoryList(['feature_flag' => $flag]);
        expect(collect($response->json('data'))->pluck('id')->all())->toEqualCanonicalizing($ids);
        expect($response->json('meta.total'))->toBe(count($ids));
    }

    $rows = collect(userDirectoryList()->json('data'))->keyBy('id');
    expect($rows[$both->id]['feature_flags'])->toEqualCanonicalizing(['morning_integration', 'repeatable_groups']);
    expect($rows[$disabled->id]['feature_flags'])->toBe([]);
    expect($rows[$legacy->id]['feature_flags'])->toBe([]);
    $this->getJson('/admin/users?feature_flag=retired_directory_flag')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('feature_flag');
});

it('takes available flags and filter validation from the current registry', function () {
    $this->actingAs(userDirectoryAdmin());
    $target = $this->createUser();
    config(['feature-flags.flags' => ['directory_test_flag' => ['label' => 'Directory test']]]);
    FeatureFlags::set($target, 'directory_test_flag', true);

    $this->getJson('/admin/users/summary')->assertOk()
        ->assertJsonPath('available_feature_flags', ['directory_test_flag']);
    userDirectoryList(['feature_flag' => 'directory_test_flag'])->assertJsonPath('meta.total', 1);
    $this->getJson('/admin/users?feature_flag=morning_integration')
        ->assertUnprocessable()->assertJsonValidationErrors('feature_flag');

    config(['feature-flags.flags' => []]);
    $this->getJson('/admin/users/summary')->assertOk()->assertJsonPath('available_feature_flags', []);
    userDirectoryList(['feature_flag' => 'any'])->assertJsonPath('meta.total', 0);
});

it('validates new filter values and rejects array parameters', function (string $key, mixed $value) {
    $this->actingAs(userDirectoryAdmin())
        ->getJson('/admin/users?' . http_build_query([$key => $value]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors($key);
})->with([
    'unknown role' => ['role', 'owner'],
    'role spelling' => ['role', 'Admin'],
    'role array' => ['role', ['admin']],
    'unknown two-factor state' => ['two_factor', 'pending'],
    'two-factor array' => ['two_factor', ['enabled']],
    'unknown feature flag' => ['feature_flag', 'unregistered_flag'],
    'feature flag array' => ['feature_flag', ['morning_integration']],
]);

it('treats empty optional filters as the unfiltered list', function () {
    $this->actingAs(userDirectoryAdmin());
    $this->createUser();

    userDirectoryList(['role' => '', 'two_factor' => '', 'feature_flag' => ''])
        ->assertJsonPath('meta.total', 2);
});

it('composes new filters with search, status, signup, plan, sorting and export pagination', function () {
    $this->actingAs(userDirectoryAdmin());
    $attributes = [
        'name' => 'Directory cohort',
        'email_verified_at' => null,
        'created_at' => now()->subDays(2),
    ];
    $createMember = function (array $overrides = [], bool $twoFactor = true, string $flag = 'morning_integration') use ($attributes): User {
        $user = $this->createUser([...$attributes, ...$overrides]);
        if ($twoFactor) {
            TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
        }
        FeatureFlags::set($user, $flag, true);

        return $user;
    };

    $expected = [];
    for ($index = 0; $index < 5; $index++) {
        $expected[] = $createMember()->id;
    }
    $createMember(['email' => 'directory-overlap@example.test']);
    $createMember(twoFactor: false);
    $createMember(flag: 'repeatable_groups');
    $createMember(['email_verified_at' => now()]);
    $createMember(['created_at' => now()->subDays(8)]);
    $createMember(['name' => 'Outside search', 'email' => 'outsider@example.test']);
    $this->createUserOnTier('lite', $createMember());

    $filters = [
        'q' => 'cohort',
        'status' => 'unverified',
        'signup' => '7d',
        'plan' => 'free',
        'role' => 'user',
        'two_factor' => 'enabled',
        'feature_flag' => 'morning_integration',
        'sort' => 'name',
        'per_page' => 2,
    ];
    $collected = [];
    for ($page = 1; $page <= 3; $page++) {
        $response = userDirectoryList([...$filters, 'page' => $page]);
        $response->assertJsonPath('meta.total', 5)->assertJsonPath('meta.current_page', $page);
        $collected = [...$collected, ...collect($response->json('data'))->pluck('id')->all()];
        if ($page === 1) {
            parse_str(parse_url($response->json('links.next'), PHP_URL_QUERY), $next);
            expect($next)->toMatchArray([...array_map('strval', $filters), 'page' => '2']);
        }
    }

    expect($collected)->toBe($expected);
    $export = userDirectoryList([...$filters, 'per_page' => 100]);
    expect(collect($export->json('data'))->pluck('id')->all())->toBe($expected);
});

it('returns the same safe projection for detail and reloads current account state on every open', function () {
    $this->actingAs(userDirectoryAdmin());
    $target = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($target);
    $this->createForm($target, $workspace);
    $auth = TwoFactorAuthentication::factory()->for($target, 'authenticatable')->create(['enabled_at' => now()]);
    FeatureFlags::set($target, 'morning_integration', true);

    $listed = userDirectoryList(['q' => $target->email])->json('data.0');
    $this->getJson('/admin/users/' . $target->id)->assertOk()->assertExactJson(['data' => $listed]);
    expect($listed)->toMatchArray([
        'plan_tier' => 'lite', 'forms_count' => 1, 'workspaces_count' => 1, 'two_factor_enabled' => true,
    ]);

    $target->update(['name' => 'Updated directory account', 'blocked_at' => now()]);
    $auth->forceFill(['enabled_at' => null])->save();
    FeatureFlags::set($target, 'morning_integration', false);
    FeatureFlags::set($target, 'repeatable_groups', true);

    $this->getJson('/admin/users/' . $target->id)->assertOk()
        ->assertJsonPath('data.name', 'Updated directory account')
        ->assertJsonPath('data.is_blocked', true)
        ->assertJsonPath('data.two_factor_enabled', false)
        ->assertJsonPath('data.feature_flags', ['repeatable_groups'])
        ->assertJsonPath('data.plan_tier', 'lite')
        ->assertJsonPath('data.forms_count', 1);
});

it('never exposes account credentials or two-factor secrets through list, detail or verification', function () {
    $this->actingAs(userDirectoryAdmin());
    $target = $this->createUser([
        'email_verified_at' => null,
        'meta' => ['private' => 'private-directory-metadata'],
    ]);
    $auth = TwoFactorAuthentication::factory()->withRecovery()->withSafeDevices()
        ->for($target, 'authenticatable')->create(['enabled_at' => now()]);

    $list = userDirectoryList(['q' => $target->email])->json('data.0');
    $detail = $this->getJson('/admin/users/' . $target->id)->assertOk()->json('data');
    $verification = $this->patchJson('/admin/users/' . $target->id . '/email-verification')
        ->assertOk()->assertJsonPath('changed', true)->json('user');

    foreach ([$list, $detail, $verification] as $row) {
        expect($row['two_factor_enabled'])->toBeTrue();
        foreach ([
            'password', 'remember_token', 'meta', 'twoFactorAuth', 'two_factor_auth',
            'shared_secret', 'recovery_codes', 'safe_devices', 'subscriptions', 'licenses',
        ] as $field) {
            expect($row)->not->toHaveKey($field);
        }
        foreach ([
            $target->getRawOriginal('password'),
            $target->remember_token,
            $auth->shared_secret,
            $auth->recovery_codes->first()['code'],
            $auth->safe_devices->first()['2fa_remember'],
            'private-directory-metadata',
        ] as $secret) {
            expect(json_encode($row))->not->toContain($secret);
        }
    }
});

it('projects two-factor state with a bounded exists query instead of loading secrets per row', function () {
    $this->actingAs(userDirectoryAdmin());
    $users = User::factory()->count(30)->create();
    foreach ($users as $user) {
        TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    }
    FeatureFlags::set($users->first(), 'morning_integration', true);
    userDirectoryList(['per_page' => 1]);
    $queries = [];
    $hydratedAuthModels = 0;

    DB::listen(function (QueryExecuted $query) use (&$queries): void {
        $queries[] = strtolower($query->sql);
    });
    Event::listen('eloquent.retrieved: ' . TwoFactorAuthentication::class, function () use (&$hydratedAuthModels): void {
        $hydratedAuthModels++;
    });

    userDirectoryList(['per_page' => 1]);
    $smallQueryCount = count($queries);
    $queries = [];
    $response = userDirectoryList(['per_page' => 25]);

    expect($queries)->toHaveCount($smallQueryCount);
    expect(count($queries))->toBeLessThanOrEqual(8);
    $authQueries = collect($queries)->filter(fn (string $sql) => str_contains($sql, 'two_factor_authentications'));
    expect($authQueries)->toHaveCount(1);
    expect($authQueries->first())->toContain('exists', 'enabled_at', 'two_factor_enabled');
    expect($hydratedAuthModels)->toBe(0);
    expect($response->json('data'))->toHaveCount(25);
    foreach ($response->json('data') as $row) {
        expect($row['two_factor_enabled'])->toBeTrue();
    }
});
