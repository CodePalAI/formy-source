<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\AdminAuditLog;
use App\Models\Billing\Subscription;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\License;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Auth\EmailVerificationService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

function userListAdmin(): User
{
    Config::set('opnform.admin_emails', ['user-list-admin@example.com']);
    Config::set('opnform.moderator_emails', ['user-list-admin@example.com']);

    return User::factory()->create([
        'email' => 'user-list-admin@example.com',
        'name' => 'List Admin',
    ]);
}

/**
 * @return array<int, string>
 */
function searchEmails(mixed $test, User $admin, string $term): array
{
    return collect($test->actingAs($admin)
        ->getJson('/admin/users?q=' . urlencode($term))
        ->assertSuccessful()
        ->json('data'))
        ->pluck('email')
        ->all();
}

it('matches the search term regardless of case', function () {
    $admin = userListAdmin();
    User::factory()->create(['email' => 'dana.cohen@example.com', 'name' => 'Dana Cohen']);

    // The exact shapes a support agent pastes out of a ticket.
    expect(searchEmails($this, $admin, 'DANA.COHEN@EXAMPLE.COM'))->toContain('dana.cohen@example.com');
    expect(searchEmails($this, $admin, 'Dana COHEN'))->toContain('dana.cohen@example.com');
    expect(searchEmails($this, $admin, 'cOhEn'))->toContain('dana.cohen@example.com');
    expect(searchEmails($this, $admin, 'EXAMPLE.COM'))->toContain('dana.cohen@example.com');
});

it('finds Hebrew names and trims surrounding whitespace', function () {
    $admin = userListAdmin();
    User::factory()->create(['email' => 'moshe@example.co.il', 'name' => 'משה לוי']);

    expect(searchEmails($this, $admin, 'לוי'))->toBe(['moshe@example.co.il']);
    expect(searchEmails($this, $admin, '   משה   '))->toBe(['moshe@example.co.il']);
});

it('escapes LIKE wildcards instead of matching the whole table', function () {
    $admin = userListAdmin();
    User::factory()->create(['email' => 'percent@example.com', 'name' => '100% Cotton']);
    User::factory()->create(['email' => 'under_score@example.com', 'name' => 'Underscore']);
    User::factory()->count(4)->create();

    // Unescaped, '%' is "match everything" and '_' is "match any character",
    // so both of these used to return the entire user table.
    expect(searchEmails($this, $admin, '%'))->toBe(['percent@example.com']);
    expect(searchEmails($this, $admin, '100%'))->toBe(['percent@example.com']);
    expect(searchEmails($this, $admin, '_'))->toBe(['under_score@example.com']);

    // A lone backslash is the escape character itself: it must not leak
    // through and turn the trailing wildcard into a literal.
    expect(searchEmails($this, $admin, '\\'))->toBeEmpty();
    expect(searchEmails($this, $admin, '%_%'))->toBeEmpty();
});

it('finds a user by their numeric id', function () {
    $admin = userListAdmin();
    $target = User::factory()->create(['email' => 'by-id@example.com', 'name' => 'By Id']);

    expect(searchEmails($this, $admin, (string) $target->id))->toContain('by-id@example.com');
});

it('uses a case-insensitive operator on postgres', function () {
    // SQLite's LIKE already folds ASCII case, so the behavioural tests above
    // pass either way — only the generated SQL can prove the production
    // (pgsql) path, where plain LIKE is case-*sensitive* and a support agent
    // pasting `Dana@Example.com` gets zero results for an account that exists.
    $query = User::on('pgsql')->newQuery();

    $apply = new \ReflectionMethod(\App\Http\Controllers\Admin\Backoffice\UserController::class, 'applySearch');
    $apply->setAccessible(true);
    $apply->invoke(app(\App\Http\Controllers\Admin\Backoffice\UserController::class), $query, 'Dana');

    $sql = strtolower($query->toSql());

    expect($sql)->toContain('ilike');
    // …and the escape character is named, because neither engine assumes one.
    expect($sql)->toContain('escape');
});

it('accepts both directions for every sortable column', function () {
    $admin = userListAdmin();

    $keys = array_keys(\App\Http\Controllers\Admin\Backoffice\UserController::sorts());

    foreach ([
        ['name', 'name_desc'],
        ['email', 'email_desc'],
        ['newest', 'oldest'],
        ['last_seen', 'last_seen_asc'],
        ['verified', 'verified_asc'],
        ['workspaces', 'workspaces_asc'],
        ['forms', 'forms_asc'],
        ['responses', 'responses_asc'],
    ] as $pair) {
        expect($keys)->toContain($pair[0]);
        expect($keys)->toContain($pair[1]);
    }

    foreach ($keys as $key) {
        $this->actingAs($admin)
            ->getJson('/admin/users?sort=' . $key)
            ->assertSuccessful();
    }
});

it('keeps rows with no value last in both directions of a nullable sort', function () {
    $admin = userListAdmin();

    $never = User::factory()->create(['email' => 'never@example.com', 'email_verified_at' => null]);
    $early = User::factory()->create(['email' => 'early@example.com', 'email_verified_at' => now()->subYear()]);
    $late = User::factory()->create(['email' => 'late@example.com', 'email_verified_at' => now()]);

    $ids = fn (string $sort) => collect($this->actingAs($admin)
        ->getJson('/admin/users?sort=' . $sort . '&per_page=100')
        ->assertSuccessful()
        ->json('data'))->pluck('id')->all();

    $desc = $ids('verified');
    $asc = $ids('verified_asc');

    // Newest verification first, then oldest — but "never verified" belongs at
    // the bottom of *both*, or the operator has to scroll past the nulls to
    // reach the data they asked to see.
    expect(array_search($late->id, $desc, true))->toBeLessThan(array_search($early->id, $desc, true));
    expect(array_search($early->id, $desc, true))->toBeLessThan(array_search($never->id, $desc, true));

    expect(array_search($early->id, $asc, true))->toBeLessThan(array_search($late->id, $asc, true));
    expect(array_search($late->id, $asc, true))->toBeLessThan(array_search($never->id, $asc, true));
});

it('breaks ties in the direction of the primary sort', function () {
    $admin = userListAdmin();

    $first = User::factory()->create(['name' => 'Tied Name', 'email' => 'tie-a@example.com']);
    $second = User::factory()->create(['name' => 'Tied Name', 'email' => 'tie-b@example.com']);

    $position = function (string $sort, int $id) use ($admin) {
        $ids = collect($this->actingAs($admin)
            ->getJson('/admin/users?sort=' . $sort . '&per_page=100')
            ->assertSuccessful()
            ->json('data'))->pluck('id')->all();

        return array_search($id, $ids, true);
    };

    expect($position('name', $first->id))->toBeLessThan($position('name', $second->id));
    expect($position('name_desc', $second->id))->toBeLessThan($position('name_desc', $first->id));
});

it('paginates a filtered list without dropping or repeating rows', function () {
    $admin = userListAdmin();
    User::factory()->count(9)->create(['email_verified_at' => null]);

    $collected = [];
    for ($page = 1; $page <= 3; $page++) {
        $payload = $this->actingAs($admin)
            ->getJson('/admin/users?status=unverified&sort=name&per_page=3&page=' . $page)
            ->assertSuccessful()
            ->json();

        $collected = array_merge($collected, collect($payload['data'])->pluck('id')->all());
        expect($payload['meta']['total'])->toBe(9);
    }

    expect($collected)->toHaveCount(9);
    expect(array_unique($collected))->toHaveCount(9);
});

it('carries workspace names without a query per row', function () {
    $admin = userListAdmin();

    $member = User::factory()->create(['email' => 'member@example.com']);
    foreach (['Alpha WS', 'Beta WS'] as $name) {
        $workspace = Workspace::factory()->create(['name' => $name]);
        $workspace->users()->attach($member->id, ['role' => 'admin']);
    }

    User::factory()->count(20)->create();

    $queries = 0;
    \Illuminate\Support\Facades\DB::listen(function () use (&$queries) {
        $queries++;
    });

    $data = collect($this->actingAs($admin)
        ->getJson('/admin/users?per_page=25')
        ->assertSuccessful()
        ->json('data'));

    // A per-row workspace lookup on a 25-row page would blow straight past
    // this; the eager load keeps it flat.
    expect($queries)->toBeLessThanOrEqual(8);

    $row = $data->firstWhere('email', 'member@example.com');
    expect($row['workspaces_count'])->toBe(2);
    expect(collect($row['workspaces'])->pluck('name')->all())->toEqualCanonicalizing(['Alpha WS', 'Beta WS']);

    $lonely = $data->firstWhere('email', $admin->email);
    expect($lonely['workspaces'])->toBe([]);
});

it('filters to verified users', function () {
    $admin = userListAdmin();
    User::factory()->create(['email' => 'yes@example.com', 'email_verified_at' => now()]);
    User::factory()->create(['email' => 'no@example.com', 'email_verified_at' => null]);

    $emails = collect($this->actingAs($admin)
        ->getJson('/admin/users?status=verified')
        ->assertSuccessful()
        ->json('data'))->pluck('email');

    expect($emails)->toContain('yes@example.com');
    expect($emails)->not->toContain('no@example.com');
});

it('returns the refreshed row when verifying an email', function () {
    $admin = userListAdmin();
    $target = User::factory()->create(['email_verified_at' => null, 'name' => 'Needs Verifying']);

    $payload = $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification")
        ->assertSuccessful()
        ->json();

    expect($payload['changed'])->toBeTrue();
    expect($payload['user']['id'])->toBe($target->id);
    expect($payload['user']['email_verified_at'])->toBe($payload['email_verified_at']);
    // Same shape as a list row, so the console can splice it into the table.
    expect($payload['user'])->toHaveKeys(['plan_tier', 'workspaces_count', 'forms_count', 'submissions_count', 'acquisition']);

    $second = $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification")
        ->assertSuccessful()
        ->json();

    expect($second['changed'])->toBeFalse();
    expect($second['email_verified_at'])->toBe($payload['email_verified_at']);
});

it('audits a failed verification instead of losing it', function () {
    $admin = userListAdmin();
    $target = User::factory()->create(['email_verified_at' => null]);

    $this->mock(EmailVerificationService::class, function ($mock) {
        $mock->shouldReceive('verify')->andThrow(new RuntimeException('database is on fire'));
    });

    $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification")
        ->assertStatus(500);

    $log = AdminAuditLog::query()->where('action', 'user.email.verify')->sole();

    expect($log->status)->toBe(AdminAuditLog::STATUS_FAILURE);
    expect($log->actor_id)->toBe($admin->id);
    expect($log->target_id)->toBe((string) $target->id);
    expect($target->fresh()->hasVerifiedEmail())->toBeFalse();
});

it('buckets the list by sign-up recency', function () {
    $admin = userListAdmin();

    User::factory()->create(['email' => 'today@example.com', 'created_at' => now()->subHours(2)]);
    User::factory()->create(['email' => 'week@example.com', 'created_at' => now()->subDays(3)]);
    User::factory()->create(['email' => 'old@example.com', 'created_at' => now()->subMonths(14)]);

    $emails = fn (string $signup) => collect($this->actingAs($admin)
        ->getJson('/admin/users?signup=' . $signup . '&per_page=100')
        ->assertSuccessful()
        ->json('data'))->pluck('email')->all();

    expect($emails('24h'))->toContain('today@example.com')
        ->not->toContain('week@example.com')
        ->not->toContain('old@example.com');

    // The buckets nest: "last 7 days" contains everything "last 24h" does, so
    // an operator widening the window never loses a row they were just looking at.
    expect($emails('7d'))->toContain('today@example.com', 'week@example.com')
        ->not->toContain('old@example.com');

    expect($emails('1y'))->toContain('today@example.com', 'week@example.com')
        ->not->toContain('old@example.com');

    expect($emails('all'))->toContain('old@example.com');


    $this->actingAs($admin)->getJson('/admin/users?signup=forever')->assertStatus(422);
});

it('separates users who built something from users who never did', function () {
    $admin = userListAdmin();

    $builder = User::factory()->create(['email' => 'builder@example.com']);
    $workspace = $this->createUserWorkspace($builder);
    $form = $this->createForm($builder, $workspace, ['title' => 'Something']);
    $form->submissions()->create(['data' => ['a' => 'b'], 'status' => FormSubmission::STATUS_COMPLETED]);

    User::factory()->create(['email' => 'lurker@example.com']);
    $emptyHanded = User::factory()->create(['email' => 'started@example.com']);
    $emptyWorkspace = $this->createUserWorkspace($emptyHanded);
    $this->createForm($emptyHanded, $emptyWorkspace, ['title' => 'No responses yet']);

    $emails = fn (string $usage) => collect($this->actingAs($admin)
        ->getJson('/admin/users?usage=' . $usage . '&per_page=100')
        ->assertSuccessful()
        ->json('data'))->pluck('email')->all();

    expect($emails('with_forms'))->toContain('builder@example.com', 'started@example.com')
        ->not->toContain('lurker@example.com');

    expect($emails('without_forms'))->toContain('lurker@example.com')
        ->not->toContain('builder@example.com');

    // "Built a form, got nothing back" is a different support conversation
    // from "never started", so responses are their own bucket.
    expect($emails('with_responses'))->toContain('builder@example.com')
        ->not->toContain('started@example.com');


    $this->actingAs($admin)->getJson('/admin/users?usage=whatever')->assertStatus(422);
});

it('composes the new filters with search, status and paging', function () {
    $admin = userListAdmin();

    $match = User::factory()->create([
        'email' => 'dana@example.com',
        'name' => 'Dana',
        'created_at' => now()->subDay(),
        'email_verified_at' => null,
    ]);
    $workspace = $this->createUserWorkspace($match);
    $this->createForm($match, $workspace, ['title' => 'Dana form']);

    // Same name, but verified and old — must not survive the combination.
    User::factory()->create([
        'email' => 'dana-old@example.com',
        'name' => 'Dana',
        'created_at' => now()->subYears(3),
        'email_verified_at' => now(),
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users?q=Dana&status=unverified&signup=7d&usage=with_forms')
        ->assertSuccessful()
        ->json();

    expect(collect($payload['data'])->pluck('email')->all())->toBe(['dana@example.com']);
    expect($payload['meta']['total'])->toBe(1);
});

/**
 * @return array<int, string>
 */
function attributionEmails(mixed $test, User $admin, string $query): array
{
    return collect($test->actingAs($admin)
        ->getJson('/admin/users?per_page=100&' . $query)
        ->assertSuccessful()
        ->json('data'))
        ->pluck('email')
        ->all();
}

it('narrows the list to one attribution value', function () {
    $admin = userListAdmin();

    User::factory()->create([
        'email' => 'paid@example.com',
        'acquisition_channel' => 'paid',
        'first_utm_source' => 'google',
        'first_utm_medium' => 'cpc',
        'first_utm_campaign' => 'summer-sale',
        'first_referrer_domain' => 'google.com',
        'first_landing_page' => 'https://formy.co.il/pricing?utm_source=google',
    ]);

    User::factory()->create([
        'email' => 'organic@example.com',
        'acquisition_channel' => 'organic',
        'first_utm_source' => 'bing',
        'first_utm_medium' => 'organic',
        'first_utm_campaign' => 'winter-sale',
        'first_referrer_domain' => 'bing.com',
        'first_landing_page' => 'https://formy.co.il/blog/forms',
    ]);

    expect(attributionEmails($this, $admin, 'source=google'))->toBe(['paid@example.com']);
    expect(attributionEmails($this, $admin, 'medium=cpc'))->toBe(['paid@example.com']);
    expect(attributionEmails($this, $admin, 'campaign=summer-sale'))->toBe(['paid@example.com']);
    expect(attributionEmails($this, $admin, 'referrer=bing.com'))->toBe(['organic@example.com']);
});

/**
 * A landing URL almost always carries the very query string that attributed
 * it, so an exact match would return nothing for the one value an operator
 * would actually type. The filter has to mean "this page", not "this link".
 */
it('matches a landing page by path rather than by exact URL', function () {
    $admin = userListAdmin();

    User::factory()->create([
        'email' => 'pricing@example.com',
        'first_landing_page' => 'https://formy.co.il/pricing?utm_source=google&gclid=abc',
    ]);
    User::factory()->create([
        'email' => 'blog@example.com',
        'first_landing_page' => 'https://formy.co.il/blog/how-to',
    ]);

    expect(attributionEmails($this, $admin, 'landing=' . urlencode('https://formy.co.il/pricing')))
        ->toBe(['pricing@example.com']);
});

/**
 * `%` is a LIKE metacharacter: unescaped it matches the entire table, which
 * would turn a filter into "show everything" without any visible sign.
 */
it('treats LIKE metacharacters in a landing filter as literal text', function () {
    $admin = userListAdmin();

    User::factory()->create(['email' => 'a@example.com', 'first_landing_page' => 'https://formy.co.il/a']);
    User::factory()->create(['email' => 'b@example.com', 'first_landing_page' => 'https://formy.co.il/b']);

    expect(attributionEmails($this, $admin, 'landing=' . urlencode('%')))->toBe([]);
});

it('finds the accounts with no attribution at all', function () {
    $admin = userListAdmin();

    User::factory()->create(['email' => 'tracked@example.com', 'acquisition_channel' => 'organic', 'first_utm_campaign' => 'spring']);
    User::factory()->create(['email' => 'untracked@example.com', 'acquisition_channel' => null, 'first_utm_campaign' => null]);
    // A capture that arrived blank rather than absent has to land in the same
    // bucket, or "untracked" under-reports for no reason an operator can see.
    User::factory()->create(['email' => 'blank@example.com', 'acquisition_channel' => '', 'first_utm_campaign' => '']);

    $untracked = attributionEmails($this, $admin, 'channel=none');
    expect($untracked)->toContain('untracked@example.com', 'blank@example.com')
        ->not->toContain('tracked@example.com');

    $noCampaign = attributionEmails($this, $admin, 'campaign=' . urlencode('(none)'));
    expect($noCampaign)->toContain('untracked@example.com', 'blank@example.com')
        ->not->toContain('tracked@example.com');
});

it('groups the list by channel with untracked accounts last', function () {
    $admin = userListAdmin();

    User::factory()->create(['email' => 'none@example.com', 'acquisition_channel' => null]);
    User::factory()->create(['email' => 'paid@example.com', 'acquisition_channel' => 'paid']);
    User::factory()->create(['email' => 'direct@example.com', 'acquisition_channel' => 'direct']);

    $ascending = collect(attributionEmails($this, $admin, 'sort=channel'))
        ->reject(fn (string $email) => $email === 'user-list-admin@example.com')
        ->values()
        ->all();

    expect($ascending)->toBe(['direct@example.com', 'paid@example.com', 'none@example.com']);

    // Untracked stays at the bottom in *both* directions — it is the absence
    // of an answer, not the largest or smallest one.
    $descending = collect(attributionEmails($this, $admin, 'sort=channel_desc'))
        ->reject(fn (string $email) => $email === 'user-list-admin@example.com')
        ->values()
        ->all();

    expect($descending)->toBe(['paid@example.com', 'direct@example.com', 'none@example.com']);
});

it('surfaces the full first-touch capture, not only the normalized columns', function () {
    $admin = userListAdmin();

    User::factory()->create([
        'email' => 'ads@example.com',
        'acquisition_channel' => 'paid',
        'acquisition_data' => [
            'utm_content' => 'hero-variant-b',
            'gclid' => 'Cj0KCQ',
            'fbclid' => 'IwAR1',
            'language' => 'he-IL',
            'screen' => ['width' => 390, 'height' => 844],
            'captured_at' => '2026-07-01T10:00:00Z',
        ],
    ]);

    $acquisition = collect($this->actingAs($admin)
        ->getJson('/admin/users?q=ads@example.com')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('email', 'ads@example.com')['acquisition'];

    expect($acquisition)->toMatchArray([
        'content' => 'hero-variant-b',
        'gclid' => 'Cj0KCQ',
        'fbclid' => 'IwAR1',
        'language' => 'he-IL',
        'screen' => '390×844',
        'captured_at' => '2026-07-01T10:00:00Z',
    ]);
});

/**
 * The blob is written from a client payload, so it can contain anything. An
 * operator must never be shown the word "Array" where a campaign belongs.
 */
it('drops non-scalar first-touch values instead of rendering them', function () {
    $admin = userListAdmin();

    User::factory()->create([
        'email' => 'malformed@example.com',
        'acquisition_data' => [
            'utm_content' => ['nested' => 'object'],
            'gclid' => '',
            'screen' => ['width' => 'wide'],
        ],
    ]);

    $acquisition = collect($this->actingAs($admin)
        ->getJson('/admin/users?q=malformed@example.com')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('email', 'malformed@example.com')['acquisition'];

    expect($acquisition['content'])->toBeNull();
    expect($acquisition['gclid'])->toBeNull();
    expect($acquisition['screen'])->toBeNull();
});

it('composes attribution filters with the rest of the list', function () {
    $admin = userListAdmin();

    $match = User::factory()->create([
        'email' => 'match@example.com',
        'created_at' => now()->subDay(),
        'email_verified_at' => null,
        'acquisition_channel' => 'paid',
        'first_utm_campaign' => 'summer-sale',
    ]);
    $workspace = $this->createUserWorkspace($match);
    $this->createForm($match, $workspace, ['title' => 'Built something']);

    // Same campaign, but verified, old and empty-handed.
    User::factory()->create([
        'email' => 'other@example.com',
        'created_at' => now()->subYears(3),
        'email_verified_at' => now(),
        'acquisition_channel' => 'paid',
        'first_utm_campaign' => 'summer-sale',
    ]);

    expect(attributionEmails($this, $admin, 'campaign=summer-sale&channel=paid&status=unverified&signup=7d&usage=with_forms'))
        ->toBe(['match@example.com']);
});

it('rejects an attribution filter that is not a string it could match', function () {
    $admin = userListAdmin();

    $this->actingAs($admin)->getJson('/admin/users?channel=carrier-pigeon')->assertStatus(422);
    $this->actingAs($admin)->getJson('/admin/users?source=' . str_repeat('a', 256))->assertStatus(422);
    $this->actingAs($admin)->getJson('/admin/users?sort=channel_sideways')->assertStatus(422);
});

/**
 * The console renders an online/offline state next to "last seen", and the two
 * timestamps behind it answer different questions: `last_seen_at` means a
 * request arrived, `last_present_at` means a person moved. Only the second is
 * evidence somebody is at the keyboard, so dropping it from the payload would
 * quietly reduce the indicator to "has an open tab".
 */
it('exposes the presence signal alongside the request signal', function () {
    $admin = userListAdmin();

    $present = now()->subMinute();
    $seen = now()->subMinutes(20);

    User::factory()->create(['email' => 'present@example.com'])
        ->forceFill(['last_present_at' => $present, 'last_seen_at' => $seen])
        ->save();

    User::factory()->create(['email' => 'quiet@example.com'])
        ->forceFill(['last_present_at' => null, 'last_seen_at' => null])
        ->save();

    $rows = collect($this->actingAs($admin)
        ->getJson('/admin/users?per_page=100')
        ->assertSuccessful()
        ->json('data'));

    $row = $rows->firstWhere('email', 'present@example.com');

    expect($row)->toHaveKey('last_present_at')
        ->and($row['last_present_at'])->toBe($present->toIso8601String())
        ->and($row['last_seen_at'])->toBe($seen->toIso8601String());

    // Present as an explicit null rather than absent: a key that appears and
    // vanishes is a contract the client would have to guess at.
    $quiet = $rows->firstWhere('email', 'quiet@example.com');

    expect($quiet)->toHaveKey('last_present_at')
        ->and($quiet['last_present_at'])->toBeNull();
});

/*
|--------------------------------------------------------------------------
| Trials, grants and who is actually paying
|--------------------------------------------------------------------------
*/

/**
 * A Paddle checkout trial: card on file, `trialing` until `trial_ends_at`.
 */
function paddleTrialUser(int $daysLeft = 5, string $tier = 'basic'): User
{
    Config::set("pricing.test.{$tier}.product_id", "prod_test_{$tier}");
    $user = User::factory()->create();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => Subscription::STATUS_TRIALING,
        'trial_ends_at' => now()->addDays($daysLeft),
    ]);
    $subscription->items()->create([
        'product_id' => "prod_test_{$tier}",
        'price_id' => 'pri_' . Str::random(10),
        'status' => Subscription::STATUS_TRIALING,
        'quantity' => 1,
    ]);

    return $user;
}

/**
 * @return \Illuminate\Support\Collection<int, array<string, mixed>>
 */
function userRows(mixed $test, User $admin, string $query = ''): \Illuminate\Support\Collection
{
    return collect($test->actingAs($admin)
        ->getJson('/admin/users?per_page=100' . ($query === '' ? '' : '&' . $query))
        ->assertSuccessful()
        ->json('data'))
        ->keyBy('id');
}

it('says where every plan comes from, and counts only real payers as paying', function () {
    $admin = userListAdmin();
    $grants = app(AdminSubscriptionService::class);

    $paid = $this->createUserOnTier('basic');
    $paddleTrial = paddleTrialUser();
    $appTrial = User::factory()->create();
    $this->startSignatureTrial($appTrial);
    $gifted = User::factory()->create();
    $grants->grantTier($gifted, 'pro', 30);
    $licensed = User::factory()->create();
    License::create([
        'license_key' => 'lic_' . Str::random(8),
        'user_id' => $licensed->id,
        'license_provider' => 'appsumo',
        'status' => License::STATUS_ACTIVE,
        'meta' => ['price_id' => 1],
    ]);
    $free = User::factory()->create();

    $rows = userRows($this, $admin);

    expect($rows[$paid->id]['billing_source'])->toBe('paid')
        ->and($rows[$paddleTrial->id]['billing_source'])->toBe('paddle_trial')
        ->and($rows[$appTrial->id]['billing_source'])->toBe('app_trial')
        ->and($rows[$gifted->id]['billing_source'])->toBe('staff_grant')
        ->and($rows[$licensed->id]['billing_source'])->toBe('license')
        ->and($rows[$free->id]['billing_source'])->toBeNull()
        // The tier still renders whatever its source.
        ->and($rows[$appTrial->id]['plan_tier'])->toBe('basic')
        ->and($rows[$gifted->id]['plan_tier'])->toBe('pro');

    $ids = fn (string $query) => userRows($this, $admin, $query)->keys()->sort()->values()->all();
    $sorted = fn (array $users) => collect($users)->pluck('id')->sort()->values()->all();

    // The Paying cohort is the real Paddle subscription. Neither trial kind
    // has paid us yet, and a staff grant never will.
    expect($ids('plan=subscribed'))->toBe($sorted([$paid]))
        ->and($ids('plan=trial'))->toBe($sorted([$paddleTrial, $appTrial]))
        ->and($ids('plan=staff_grant'))->toBe($sorted([$gifted]))
        // A row badged Basic is in the Basic filter however it got there.
        ->and($ids('plan=basic'))->toBe($sorted([$paid, $paddleTrial, $appTrial]))
        ->and($ids('plan=pro'))->toBe($sorted([$gifted]));

    // The snapshot runs the same rules, so its numbers are the drill-downs'.
    $summary = $this->actingAs($admin)->getJson('/admin/users/summary')->assertSuccessful()->json();
    expect($summary['paying'])->toBe(1)
        ->and($summary['trials'])->toBe(2);
});

it('ranks an account with a paid plan as paying even with a grant on the side', function () {
    $admin = userListAdmin();
    $user = $this->createUserOnTier('pro');
    app(AdminSubscriptionService::class)->grantTier($user, 'basic', 30);

    $rows = userRows($this, $admin, 'plan=subscribed');

    expect($rows->keys()->all())->toBe([$user->id])
        ->and($rows[$user->id]['billing_source'])->toBe('paid')
        ->and(userRows($this, $admin, 'plan=staff_grant'))->toBeEmpty();
});

it('shows a running signature-form trial with its days left and reminder', function () {
    // Days left are calendar days in Israel time; midday in June keeps a DST
    // change out of the count.
    Carbon::setTestNow('2026-06-10 09:00:00');
    $admin = userListAdmin();
    $user = User::factory()->create();
    $offer = $this->startSignatureTrial($user);

    $trial = userRows($this, $admin)[$user->id]['trial'];
    expect($trial)->toMatchArray([
        'kind' => 'app_trial',
        'tier' => 'basic',
        'outcome' => 'active',
        'days_left' => 14,
        'reminder_sent_at' => null,
        'ended_email_sent_at' => null,
        'converted_at' => null,
        // The list does not pay an audit lookup per row for the form.
        'form' => null,
    ])->and($trial['ends_at'])->toBe($offer->subscription->ends_at->toIso8601String())
        ->and($trial)->not->toHaveKey('offer_id');

    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    $trial = userRows($this, $admin)[$user->id]['trial'];
    expect($trial['days_left'])->toBe(2)
        ->and($trial['reminder_sent_at'])->not->toBeNull();

    Carbon::setTestNow();
});

it('shows a trial that ran out as lapsed, with the ended email', function () {
    // The trial's clock runs from the real time of day, so fifteen days on can
    // land at night or on Shabbat and the send window would hold the email.
    // Holding it is covered in PlanTrialEmailWindowTest.
    Config::set('email.send_window.categories', []);
    $admin = userListAdmin();
    $user = User::factory()->create();
    $this->startSignatureTrial($user);

    Carbon::setTestNow(Carbon::now()->addDays(15));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    $row = userRows($this, $admin)[$user->id];
    expect($row['billing_source'])->toBeNull()
        ->and($row['plan_tier'])->toBe('free')
        ->and($row['trial'])->toMatchArray([
            'kind' => 'app_trial',
            'outcome' => 'lapsed',
            'days_left' => null,
        ])
        ->and($row['trial']['ended_email_sent_at'])->not->toBeNull()
        ->and(userRows($this, $admin, 'plan=trial'))->not->toHaveKey($user->id);

    Carbon::setTestNow();
});

it('dates a trial revoked early to its revocation', function () {
    $admin = userListAdmin();
    $user = User::factory()->create();
    $this->startSignatureTrial($user);

    Carbon::setTestNow(Carbon::now()->addDays(4));
    app(AdminSubscriptionService::class)->revokeManualGrants($user);

    // Not the planned end ten days from now: "lapsed" next to a future date
    // would contradict itself.
    expect(userRows($this, $admin)[$user->id]['trial'])->toMatchArray([
        'outcome' => 'lapsed',
        'ends_at' => Carbon::now()->toIso8601String(),
        'ended_email_sent_at' => null,
    ]);

    Carbon::setTestNow();
});

it('counts days left in calendar days, so the last day reads zero', function () {
    $admin = userListAdmin();
    Carbon::setTestNow('2026-06-10 09:00:00');
    $user = paddleTrialUser(daysLeft: 1);

    // 09:00 UTC is midday in Israel; the trial ends at midday tomorrow.
    expect(userRows($this, $admin)[$user->id]['trial']['days_left'])->toBe(1);

    // 20:30 UTC tonight is 23:30 in Israel: one calendar day, not 12.5 hours.
    Carbon::setTestNow('2026-06-10 20:30:00');
    expect(userRows($this, $admin)[$user->id]['trial']['days_left'])->toBe(1);

    // 22:30 UTC is already tomorrow in Israel, the day the trial ends.
    Carbon::setTestNow('2026-06-10 22:30:00');
    expect(userRows($this, $admin)[$user->id]['trial']['days_left'])->toBe(0);

    Carbon::setTestNow();
});

it('shows a trial that turned into a paid plan as converted', function () {
    $admin = userListAdmin();
    $user = User::factory()->create();
    $this->startSignatureTrial($user);

    Carbon::setTestNow(Carbon::now()->addDays(5));
    $this->createUserOnTier('basic', $user);
    // A paid checkout ends the trial grant without the "trial ended" email.
    app(AdminSubscriptionService::class)->revokeManualGrants($user);

    $row = userRows($this, $admin)[$user->id];
    expect($row['billing_source'])->toBe('paid')
        ->and($row['trial']['outcome'])->toBe('converted')
        ->and($row['trial']['converted_at'])->toBe(Carbon::now()->toIso8601String())
        ->and($row['trial']['ended_email_sent_at'])->toBeNull();

    Carbon::setTestNow();
});

it('shows a trial a staff member extended as a grant, not a trial', function () {
    $admin = userListAdmin();
    $user = User::factory()->create();
    $this->startSignatureTrial($user);
    app(AdminSubscriptionService::class)->grantTier($user, 'pro', 30);

    $row = userRows($this, $admin)[$user->id];
    expect($row['billing_source'])->toBe('staff_grant')
        ->and($row['trial']['outcome'])->toBe('extended')
        ->and(userRows($this, $admin, 'plan=staff_grant'))->toHaveKey($user->id)
        ->and(userRows($this, $admin, 'plan=trial'))->not->toHaveKey($user->id);
});

it('shows a Paddle trial with the card on file', function () {
    Carbon::setTestNow('2026-06-10 09:00:00');
    $admin = userListAdmin();
    $user = paddleTrialUser(daysLeft: 5);

    expect(userRows($this, $admin)[$user->id]['trial'])->toMatchArray([
        'kind' => 'paddle_trial',
        'tier' => 'basic',
        'outcome' => 'active',
        'days_left' => 5,
    ]);

    Carbon::setTestNow();
});

it('names the form that started the trial on the detail read', function () {
    // phpunit.xml turns the billing audit category off; the trial's audit
    // row is where the starting form is recorded.
    Config::set('audit.categories.billing', true);
    $admin = userListAdmin();
    $user = User::factory()->create();
    $this->startSignatureTrial($user);
    $form = Form::query()->where('creator_id', $user->id)->sole();

    $trial = $this->actingAs($admin)->getJson("/admin/users/{$user->id}")
        ->assertSuccessful()
        ->json('data.trial');

    expect($trial['form'])->toBe([
        'id' => $form->id,
        'slug' => $form->slug,
        'title' => $form->title,
        'deleted' => false,
    ]);

    // Deleting the form later does not erase where the trial came from.
    $form->delete();

    expect($this->actingAs($admin)->getJson("/admin/users/{$user->id}")->json('data.trial.form'))
        ->toMatchArray(['id' => $form->id, 'slug' => $form->slug, 'deleted' => true]);
});

it('classifies trials and grants without a query per row', function () {
    $admin = userListAdmin();
    $grants = app(AdminSubscriptionService::class);

    $seed = function (int $count) use ($grants) {
        for ($i = 0; $i < $count; $i++) {
            $this->startSignatureTrial(User::factory()->create());
            $grants->grantTier(User::factory()->create(), 'pro', 30);
            paddleTrialUser();
            $this->createUserOnTier('basic');
        }
    };

    $measure = function () use ($admin) {
        $count = 0;
        DB::listen(function () use (&$count) {
            $count++;
        });
        $this->actingAs($admin)->getJson('/admin/users?per_page=100')->assertSuccessful();

        return $count;
    };

    // Each measurement is warmed first: seeding flushes the cache the
    // account-feature-flag check reads, and that one query is not per row.
    $seed(2);
    $measure();
    $withTwo = $measure();

    $seed(3);
    $measure();
    $withFive = $measure();

    expect($withFive)->toBe($withTwo);
});
