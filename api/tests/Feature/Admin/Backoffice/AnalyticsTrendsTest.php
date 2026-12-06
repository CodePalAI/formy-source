<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;

/**
 * The trends screen is a series of claims about the business. These tests pin
 * down the claims that are easy to break silently: that a quiet day is a zero
 * rather than a missing point, that "last 30 days" is 30 points, that the
 * still-filling bucket is flagged instead of reading as a collapse, and that
 * the funnel stages really are subsets of one another.
 */
beforeEach(function () {
    Cache::flush();
});

function trendsAdmin(): User
{
    Config::set('opnform.admin_emails', ['trends-admin@example.com']);
    Config::set('opnform.moderator_emails', ['trends-admin@example.com']);

    return User::factory()->create([
        'email' => 'trends-admin@example.com',
        'created_at' => Carbon::now()->subYears(3),
    ]);
}

function trendsSummary(User $admin, string $range): array
{
    return test()->actingAs($admin)
        ->getJson("/admin/analytics/summary?range={$range}")
        ->assertSuccessful()
        ->json();
}

/**
 * Eloquent formats a Carbon in whatever timezone the instance carries, and
 * re-reads it in the app timezone — so a fixture built in UTC silently shifts.
 * Normalising here keeps "09:00 in Jerusalem" meaning exactly that.
 */
function atLocalTime(string $localTimestamp): Carbon
{
    return Carbon::parse($localTimestamp, 'Asia/Jerusalem')
        ->setTimezone((string) config('app.timezone', 'UTC'));
}

function seedSignupAt(string $localTimestamp): User
{
    return User::factory()->create(['created_at' => atLocalTime($localTimestamp)]);
}

it('reports composed committed storage consistently without assigning orphan or pending bytes', function () {
    $admin = trendsAdmin();
    $first = Workspace::create(['name' => 'Legacy storage']);
    $second = Workspace::create(['name' => 'Native storage']);
    $first->forceFill(['storage_used_bytes' => 200])->save();
    $second->forceFill(['storage_used_bytes' => 5])->save();
    \Illuminate\Support\Facades\DB::table('submission_file_budgets')->insert([
        ['workspace_id' => $first->id, 'committed_bytes' => 10, 'pending_bytes' => 99999],
        ['workspace_id' => $second->id, 'committed_bytes' => 500, 'pending_bytes' => 99999],
        ['workspace_id' => 999999, 'committed_bytes' => 999999, 'pending_bytes' => 99999],
    ]);
    $storage = trendsSummary($admin, '7d')['health']['storage'];
    expect($storage)->toBe([
        'available' => true, 'total_bytes' => 715, 'max_bytes' => 505, 'consuming_workspaces' => 2,
        'top' => [
            ['key' => (string) $second->id, 'label' => 'Native storage', 'count' => 505],
            ['key' => (string) $first->id, 'label' => 'Legacy storage', 'count' => 210],
        ],
    ]);
});

it('returns exactly one point per bucket for every preset range', function (string $range, int $expected) {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:35:00+03:00'));
    $admin = trendsAdmin();

    $payload = trendsSummary($admin, $range);

    expect($payload['signups']['timeseries'])->toHaveCount($expected)
        ->and($payload['period']['bucket_count'])->toBe($expected)
        ->and($payload['product']['submissions']['timeseries'])->toHaveCount($expected);
})->with([
    ['24h', 24],
    ['3d', 12],
    ['7d', 7],
    ['14d', 14],
    ['30d', 30],
    ['90d', 90],
    ['1y', 12],
]);

it('fills quiet days with an explicit zero instead of dropping the point', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:35:00+03:00'));
    $admin = trendsAdmin();

    seedSignupAt('2026-07-15T09:00:00');
    seedSignupAt('2026-07-19T09:00:00');

    $series = collect(trendsSummary($admin, '7d')['signups']['timeseries']);

    // Dropping the empty days would compress five calendar days into two
    // points and turn a flat week into a spike.
    expect($series)->toHaveCount(7)
        ->and($series->pluck('count')->all())->toBe([0, 1, 0, 0, 0, 1, 0])
        ->and($series->first()['date'])->toStartWith('2026-07-14T00:00:00');
});

it('anchors buckets on local calendar boundaries, not on the request time', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:35:00+03:00'));
    $admin = trendsAdmin();

    $payload = trendsSummary($admin, '24h');
    $starts = collect($payload['signups']['timeseries'])
        ->map(fn (array $point) => Carbon::parse($point['date'])->setTimezone('Asia/Jerusalem'));

    expect($payload['period']['timezone'])->toBe('Asia/Jerusalem')
        ->and($starts->every(fn (Carbon $start) => $start->minute === 0 && $start->second === 0))->toBeTrue()
        ->and($starts->last()->hour)->toBe(10);
});

it('flags the still-filling bucket so its dip is not read as a collapse', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:35:00+03:00'));
    $admin = trendsAdmin();

    $period = trendsSummary($admin, '30d')['period'];

    expect($period['partial_bucket_at'])->toStartWith('2026-07-20T00:00:00')
        ->and($period['complete_bucket_count'])->toBe(29)
        ->and($period['bucket_count'])->toBe(30);
});

it('marks nothing as partial when the range ends on a bucket boundary', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T00:00:00+03:00'));
    $admin = trendsAdmin();

    $period = trendsSummary($admin, '1y')['period'];

    // Midnight on the 20th is still inside July's bucket, which is unfinished.
    expect($period['partial_bucket_at'])->toStartWith('2026-07-01T00:00:00')
        ->and($period['granularity'])->toBe('month');
});

it('counts a signup in the bucket of its local day, not its UTC day', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    // 00:30 Jerusalem on the 19th is 21:30 UTC on the 18th.
    seedSignupAt('2026-07-19T00:30:00');

    $series = collect(trendsSummary($admin, '7d')['signups']['timeseries'])
        ->keyBy(fn (array $point) => Carbon::parse($point['date'])->setTimezone('Asia/Jerusalem')->toDateString());

    expect($series['2026-07-19']['count'])->toBe(1)
        ->and($series['2026-07-18']['count'])->toBe(0);
});

it('emits a previous-period series aligned point-for-point with the current one', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    seedSignupAt('2026-07-18T09:00:00');
    seedSignupAt('2026-07-10T09:00:00');

    $payload = trendsSummary($admin, '7d');
    $current = $payload['signups']['timeseries'];
    $previous = $payload['signups']['previous_timeseries'];

    expect($previous)->toHaveCount(count($current))
        ->and(collect($current)->sum('count'))->toBe(1)
        ->and(collect($previous)->sum('count'))->toBe(1)
        ->and(Carbon::parse($previous[0]['date'])->toDateString())->toBe('2026-07-07')
        ->and($payload['period']['comparison_available'])->toBeTrue();
});

it('omits the comparison series when there is no baseline window', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    $payload = trendsSummary($admin, 'all');

    expect($payload['signups']['previous_timeseries'])->toBeNull()
        ->and($payload['period']['comparison_available'])->toBeFalse();
});

it('keeps every funnel stage a subset of the stage above it', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    // A user who built a form without ever verifying their email is exactly
    // the case that used to push a stage above 100% of its predecessor.
    $unverified = User::factory()->create([
        'email' => 'unverified@business.test',
        'created_at' => Carbon::now()->subDays(2),
        'email_verified_at' => null,
    ]);
    $unverified->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_'.str_repeat('a', 26),
        'status' => 'active',
        'created_at' => Carbon::now()->subDay(),
    ]);
    $workspace = Workspace::factory()->create();
    $unverified->workspaces()->sync([$workspace->id => ['role' => 'admin']]);
    Form::factory()->create([
        'workspace_id' => $workspace->id,
        'creator_id' => $unverified->id,
        'properties' => [],
        'created_at' => Carbon::now()->subDay(),
    ]);
    $funnel = trendsSummary($admin, '7d')['funnel'];
    $stages = ['signed_up', 'verified', 'built_form', 'got_response', 'subscription_status'];

    foreach (array_slice($stages, 1) as $index => $stage) {
        expect($funnel[$stage])->toBeLessThanOrEqual($funnel[$stages[$index]]);
    }

    // Raw activation counts remain visible outside the cumulative verified
    // cohort, without treating subscription status as evidence of payment.
    expect($funnel)->not->toHaveKey('paid')
        ->and($funnel['totals'])->not->toHaveKey('paid')
        ->and($funnel['totals']['built_form'])->toBeGreaterThanOrEqual($funnel['built_form'])
        ->and($funnel['built_form'])->toBe(0)
        ->and($funnel['totals']['built_form'])->toBe(1)
        ->and($funnel['subscription_status'])->toBe(0)
        ->and($funnel['totals']['subscription_status'])->toBe(1);
});

it('never reports a rate above 100% or divides by an empty period', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    $payload = trendsSummary($admin, '24h');

    expect($payload['funnel']['signed_up'])->toBe(0)
        ->and($payload['plans']['subscription_status_rate'])->toBeNull()
        ->and($payload['plans'])->not->toHaveKey('conversion_rate')
        ->and($payload['engagement']['stickiness'])->toBeGreaterThanOrEqual(0)
        ->and($payload['engagement']['stickiness'])->toBeLessThanOrEqual(1)
        ->and($payload['acquisition']['coverage']['rate'])->toBeGreaterThanOrEqual(0);
});

it('excludes records created after the observed window from the range totals', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    seedSignupAt('2026-07-20T09:00:00');
    // Eight days back is outside a 7-day window that starts on the 14th.
    seedSignupAt('2026-07-12T09:00:00');

    $payload = trendsSummary($admin, '7d');

    expect($payload['signups']['total_in_range'])->toBe(1)
        ->and(collect($payload['signups']['timeseries'])->sum('count'))->toBe(1);
});

it('keeps the range total equal to the sum of its buckets', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    $user = seedSignupAt('2026-07-16T09:00:00');
    $workspace = Workspace::factory()->create();
    $user->workspaces()->sync([$workspace->id => ['role' => 'admin']]);
    $form = Form::factory()->create([
        'workspace_id' => $workspace->id,
        'creator_id' => $user->id,
        'properties' => [],
        'created_at' => atLocalTime('2026-07-16T10:00:00'),
    ]);
    // Creation time is immutable once stored; set the fixture time before its first save.
    $form->submissions()->make(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED])
        ->forceFill(['created_at' => atLocalTime('2026-07-17T11:00:00')])
        ->save();

    $payload = trendsSummary($admin, '30d');

    expect(collect($payload['signups']['timeseries'])->sum('count'))
        ->toBe($payload['signups']['total_in_range'])
        ->and(collect($payload['product']['submissions']['timeseries'])->sum('count'))
        ->toBe($payload['product']['submissions']['total_in_range'])
        ->and($payload['product']['submissions']['total_in_range'])->toBe(1)
        ->and($payload['product']['forms_created']['total_in_range'])->toBe(1);
});

it('reports retention buckets that partition the whole user base', function () {
    Carbon::setTestNow(Carbon::parse('2026-07-20T10:00:00+03:00'));
    $admin = trendsAdmin();

    User::factory()->create(['last_seen_at' => Carbon::now()->subDays(3)]);
    User::factory()->create(['last_seen_at' => Carbon::now()->subDays(45)]);
    User::factory()->create(['last_seen_at' => null]);

    $payload = trendsSummary($admin, '30d');
    $retention = $payload['retention'];
    $sum = $retention['seen_7d'] + $retention['seen_30d'] + $retention['seen_90d']
        + $retention['older'] + $retention['never'];

    expect($sum)->toBe($retention['total'])
        ->and($retention['total'])->toBe($payload['coverage']['users_total']);
});

it('counts a day, a week, 30 and 90 days of activity as rolling hours when the clocks change', function (string $at) {
    // Seven calendar days back across a clock change are a week and an hour, or an hour less: a
    // user last seen a second past a week's edge was a weekly user too (October 25, 2026).
    Carbon::setTestNow(Carbon::parse($at, 'Asia/Jerusalem'));
    $admin = trendsAdmin();
    // The admin asking is seen now, in every window.
    $admin->forceFill(['last_seen_at' => Carbon::now()])->save();

    // Last seen just inside and just outside each window's edge, on the absolute clock.
    foreach ([1, 7, 30, 90] as $days) {
        User::factory()->create(['last_seen_at' => Carbon::now()->utc()->subDays($days)->addSecond()]);
        User::factory()->create(['last_seen_at' => Carbon::now()->utc()->subDays($days)->subSecond()]);
    }
    // A cohort two months back: one user active a second inside its 30 days, one a second outside.
    $cohort = Carbon::now('Asia/Jerusalem')->subMonths(2)->startOfMonth()->addDays(3);
    User::factory()->create(['created_at' => $cohort, 'last_seen_at' => Carbon::now()->utc()->subDays(30)->addSecond()]);
    User::factory()->create(['created_at' => $cohort, 'last_seen_at' => Carbon::now()->utc()->subDays(30)->subSecond()]);

    $payload = trendsSummary($admin, '30d');
    $retention = $payload['retention'];
    $cohortRow = collect($payload['cohorts']['items'])->firstWhere('cohort', $cohort->format('Y-m'));

    // The admin, and each pair split at its edge: a day (1), a week (+ a day's outside, a week's
    // inside), 30 days (+ a week's outside, 30's inside and the cohort's), 90 days, and older.
    expect($payload['engagement']['dau'])->toBe(2)
        ->and($payload['engagement']['wau'])->toBe(4)
        ->and($payload['engagement']['mau'])->toBe(7)
        ->and($retention['seen_7d'])->toBe(4)
        ->and($retention['seen_30d'])->toBe(3)
        ->and($retention['seen_90d'])->toBe(3)
        ->and($retention['older'])->toBe(1)
        ->and($retention['never'])->toBe(0)
        ->and($cohortRow['users'])->toBe(2)
        ->and($cohortRow['active_30d'])->toBe(1);
})->with([
    // Israel: back an hour on Sunday 2026-10-25 at 02:00, forward on Friday 2027-03-26 at 02:00.
    'just after the clocks went back' => ['2026-10-25 05:00:00'],
    'just after the clocks went forward' => ['2027-03-26 05:00:00'],
    'a week with no change' => ['2026-10-20 12:00:00'],
]);

afterEach(function () {
    Carbon::setTestNow();
});
