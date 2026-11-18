<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\AdminAuditLog;
use App\Models\Billing\Subscription;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Billing\SubscriptionState;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

function overviewAdmin(): User
{
    Config::set('opnform.admin_emails', ['overview-admin@example.com']);
    Config::set('opnform.moderator_emails', ['overview-admin@example.com']);

    // Deliberately older than every window the overview reports, so the
    // fixture admin never quietly counts towards a "new this week" figure.
    return User::factory()->create([
        'email' => 'overview-admin@example.com',
        'created_at' => now()->subYear(),
    ]);
}

function overviewPayload($test): array
{
    return $test->getJson('/admin/overview')->assertSuccessful()->json();
}

/** `created_at` is guarded on both models below, so backdating needs a force-write. */
function overviewSubmission(Form $form, string $status, ?Carbon $at = null): FormSubmission
{
    $attributes = [
        'form_id' => $form->id,
        'data' => [],
        'status' => $status,
    ];

    if ($at) {
        $attributes['created_at'] = $at;
        $attributes['updated_at'] = $at;
    }

    return FormSubmission::query()->forceCreate($attributes);
}

function overviewAuditEntry(User $actor, string $status, ?Carbon $at = null): AdminAuditLog
{
    $entry = AdminAuditLog::create([
        'actor_id' => $actor->id,
        'actor_role' => AdminAuditLog::ROLE_ADMIN,
        'action' => 'user.block',
        'status' => $status,
        'summary' => 'overview fixture',
    ]);

    if ($at) {
        $entry->forceFill(['created_at' => $at])->saveQuietly();
    }

    return $entry;
}

it('counts every user, including the unverified ones, and breaks the base down', function () {
    $admin = overviewAdmin();
    User::factory()->count(4)->create(['created_at' => now()->subMonths(6)]);
    User::factory()->count(3)->create([
        'email_verified_at' => null,
        'created_at' => now()->subMonths(6),
    ]);
    User::factory()->create(['blocked_at' => now(), 'created_at' => now()->subMonths(6)]);

    $users = overviewPayload($this->actingAs($admin))['users'];

    // 1 admin + 4 verified + 3 unverified + 1 blocked.
    expect($users['total'])->toBe(9)
        ->and($users['unverified'])->toBe(3)
        ->and($users['verified'])->toBe(6)
        ->and($users['blocked'])->toBe(1)
        ->and($users['verified'] + $users['unverified'])->toBe($users['total']);
});

it('scopes each sign-up window to a trailing period with its own baseline', function () {
    $admin = overviewAdmin();

    User::factory()->count(2)->create(['created_at' => now()->subHours(3)]);
    User::factory()->create(['created_at' => now()->subDays(3)]);
    User::factory()->create(['created_at' => now()->subDays(20)]);
    // Baseline for the week, and still inside the month.
    User::factory()->count(5)->create(['created_at' => now()->subDays(10)]);
    // Baseline for the month only.
    User::factory()->count(7)->create(['created_at' => now()->subDays(45)]);
    // Older than every window, so it may only ever land in `total`.
    User::factory()->create(['created_at' => now()->subDays(400)]);

    $users = overviewPayload($this->actingAs($admin))['users'];

    expect($users['new_24h'])->toBe(2)
        ->and($users['new_7d'])->toBe(3)
        ->and($users['previous_7d'])->toBe(5)
        ->and($users['new_30d'])->toBe(9)
        ->and($users['previous_30d'])->toBe(7);
});

it('does not let a sign-up on the window edge fall into two windows at once', function () {
    $admin = overviewAdmin();

    // Exactly 7 days + 1 second old: outside the current week, inside the
    // baseline. An inclusive-on-both-ends comparison would count it twice
    // and report a trend that never moves.
    User::factory()->create(['created_at' => now()->subDays(7)->subSecond()]);

    $users = overviewPayload($this->actingAs($admin))['users'];

    expect($users['new_7d'])->toBe(0)
        ->and($users['previous_7d'])->toBe(1);
});

it('keeps a week 168 hours long when the clocks change, and the days of its charts calendar days', function (string $at, string $today, string $engagementStart) {
    // The night the clocks went back, a week back on the calendar was a week and an hour: the
    // sign-up just past the edge counted in both weeks, until November 1 (October 25, 2026).
    $this->travelTo(Carbon::parse($at, 'Asia/Jerusalem'));
    $admin = overviewAdmin();

    // Just inside and just outside each window's edge, on the absolute clock.
    foreach ([7, 14, 30, 60] as $days) {
        User::factory()->create(['created_at' => now()->utc()->subDays($days)->addSecond()]);
        User::factory()->create(['created_at' => now()->utc()->subDays($days)->subSecond()]);
    }

    $overview = overviewPayload($this->actingAs($admin));
    $users = $overview['users'];

    expect($users['new_24h'])->toBe(0)
        // 7 + 1 second inside; 7 + 1 second out and 14 - 1 second in the week before.
        ->and($users['new_7d'])->toBe(1)
        ->and($users['previous_7d'])->toBe(2)
        // Everything up to 30 days and a second short of it; 30 days and a second out, 60 short of it, before.
        ->and($users['new_30d'])->toBe(5)
        ->and($users['previous_30d'])->toBe(2)
        // The channels' 30 days are the same 30 days.
        ->and($overview['acquisition']['total'])->toBe(5)
        // The charts keep the business calendar: today's bucket starts at its local midnight, and
        // the engagement week is seven calendar days.
        ->and(end($users['timeseries'])['date'])->toBe($today)
        ->and($overview['engagement']['window_start'])->toBe($engagementStart)
        ->and($overview['engagement']['window_end'])->toBe(Carbon::parse($at, 'Asia/Jerusalem')->toDateString());
})->with([
    // Israel: back an hour on the last Sunday of October at 02:00, forward on the Friday before
    // the last Sunday of March at 02:00 (the tz database: 2026-10-25, 2027-03-26).
    'just after the clocks went back' => ['2026-10-25 05:00:00', '2026-10-25T00:00:00+03:00', '2026-10-19'],
    'just after the clocks went forward' => ['2027-03-26 05:00:00', '2027-03-26T00:00:00+02:00', '2027-03-20'],
    'a week with no change' => ['2026-10-20 12:00:00', '2026-10-20T00:00:00+03:00', '2026-10-14'],
]);

it('separates trashed forms from active ones instead of hiding them', function () {
    $admin = overviewAdmin();
    $workspace = createUserWorkspace($admin);

    createForm($admin, $workspace, ['title' => 'Live one', 'properties' => []]);
    createForm($admin, $workspace, ['title' => 'Live two', 'properties' => []]);
    $trashed = createForm($admin, $workspace, ['title' => 'Deleted', 'properties' => []]);
    $trashed->delete();

    $forms = overviewPayload($this->actingAs($admin))['forms'];

    expect($forms['active'])->toBe(2)
        ->and($forms['trashed'])->toBe(1)
        ->and($forms['total'])->toBe(3)
        // A form deleted today must not inflate "created this week".
        ->and($forms['new_7d'])->toBe(2);
});

it('counts completed submissions only, so the card agrees with the trends tab', function () {
    $admin = overviewAdmin();
    $workspace = createUserWorkspace($admin);
    $form = createForm($admin, $workspace, ['properties' => []]);

    overviewSubmission($form, FormSubmission::STATUS_COMPLETED, now()->subDays(2));
    overviewSubmission($form, FormSubmission::STATUS_COMPLETED, now()->subDays(2));
    overviewSubmission($form, FormSubmission::STATUS_COMPLETED, now()->subDays(9));
    overviewSubmission($form, FormSubmission::STATUS_PARTIAL, now()->subDays(2));

    $submissions = overviewPayload($this->actingAs($admin))['submissions'];

    expect($submissions['total'])->toBe(3)
        ->and($submissions['last_7d'])->toBe(2)
        ->and($submissions['previous_7d'])->toBe(1);
});

it('breaks the audit trail down by outcome so failures are visible', function () {
    $admin = overviewAdmin();

    overviewAuditEntry($admin, AdminAuditLog::STATUS_SUCCESS);
    overviewAuditEntry($admin, AdminAuditLog::STATUS_SUCCESS);
    overviewAuditEntry($admin, AdminAuditLog::STATUS_FAILURE);
    overviewAuditEntry($admin, AdminAuditLog::STATUS_FAILURE, now()->subDays(3));

    $audit = overviewPayload($this->actingAs($admin))['audit'];

    expect($audit['last_24h'])->toBe(3)
        ->and($audit['failures_24h'])->toBe(1)
        ->and($audit['last_7d'])->toBe(4)
        ->and($audit['failures_7d'])->toBe(2);
});

it('counts subscriptions by the state the subscriptions tab renders and filters by', function () {
    $admin = overviewAdmin();
    $owner = User::factory()->create();

    // Scheduled to cancel: Paddle still calls it `active`.
    $owner->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
        'ends_at' => now()->addDays(5),
    ]);
    $owner->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'trialing',
        'ends_at' => null,
    ]);
    $owner->subscriptions()->create([
        'type' => 'enterprise',
        'paddle_id' => Str::random(),
        'status' => 'active',
        'ends_at' => null,
    ]);
    $owner->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'past_due',
    ]);
    // Live status, end date already gone: the row contradicts itself and is over.
    $owner->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
        'ends_at' => now()->subDay(),
    ]);
    // Cancelled but still inside the period the customer paid for.
    $owner->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'canceled',
        'ends_at' => now()->addDays(3),
    ]);

    $subscriptions = overviewPayload($this->actingAs($admin))['subscriptions'];

    expect($subscriptions['total'])->toBe(6)
        ->and($subscriptions['active'])->toBe(1)
        ->and($subscriptions['trialing'])->toBe(1)
        ->and($subscriptions['past_due'])->toBe(1)
        // Failed payment + both cancellations landing inside a week.
        ->and($subscriptions['attention'])->toBe(3)
        ->and($subscriptions['by_state'])->toBe([
            'canceling' => 2,
            'active' => 1,
            'trialing' => 1,
            'past_due' => 1,
            'ended' => 1,
        ]);
});

it('keeps its state counts identical to the shared derivation', function () {
    // The overview must never grow its own opinion of what "active" means:
    // a number an operator cannot reproduce by clicking through to the
    // subscriptions tab is worse than no number. This fails loudly if the
    // shared rules move underneath it.
    $admin = overviewAdmin();
    $owner = User::factory()->create();

    $rows = [
        ['status' => 'active', 'ends_at' => null],
        ['status' => 'active', 'ends_at' => now()->addDays(2)],
        ['status' => 'active', 'ends_at' => now()->subDays(2)],
        ['status' => 'trialing', 'trial_ends_at' => now()->addDay()],
        ['status' => 'trialing', 'trial_ends_at' => now()->subDay()],
        ['status' => 'past_due'],
        ['status' => 'paused', 'paused_at' => now()->subDay()],
        ['status' => 'paused', 'paused_at' => now()->addDay()],
        ['status' => 'canceled'],
    ];

    foreach ($rows as $row) {
        $owner->subscriptions()->create($row + [
            'type' => 'default',
            'paddle_id' => Str::random(),
        ]);
    }

    // Trials and grants: the running signature-form trial, a staff gift, and
    // a gift revoked early. Their state depends on where they came from.
    $grants = app(\App\Service\Admin\AdminSubscriptionService::class);
    $this->startSignatureTrial(User::factory()->create());
    $grants->grantTier(User::factory()->create(), 'pro', 30);
    $revoked = User::factory()->create();
    $grants->grantTier($revoked, 'basic', 30);
    $grants->revokeManualGrants($revoked);

    $expected = Subscription::all()
        ->groupBy(fn (Subscription $subscription) => SubscriptionState::for($subscription))
        ->map->count()
        ->all();

    $actual = overviewPayload($this->actingAs($admin))['subscriptions']['by_state'];

    // Compared key-wise: ordering between equal counts is a presentation
    // detail and is asserted by the test above.
    ksort($expected);
    ksort($actual);

    expect($actual)->toBe($expected);
});

it('counts only paid subscriptions as paying', function () {
    $admin = overviewAdmin();
    $owner = User::factory()->create();

    // Paying: a live Paddle subscription past any trial.
    $owner->subscriptions()->create(['type' => 'default', 'paddle_id' => Str::random(), 'status' => 'active']);
    // Not paying, though every one of them renders a plan.
    $owner->subscriptions()->create(['type' => 'default', 'paddle_id' => Str::random(), 'status' => 'trialing', 'trial_ends_at' => now()->addDays(5)]);
    $this->startSignatureTrial(User::factory()->create());
    // An open-ended staff grant derives to `active` like a paying row does.
    User::factory()->create()->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX . Str::uuid(),
        'status' => 'active',
    ]);

    $subscriptions = overviewPayload($this->actingAs($admin))['subscriptions'];

    expect($subscriptions['active'])->toBe(2)
        ->and($subscriptions['paying'])->toBe(1)
        // Both trial kinds are trials, card on file or not.
        ->and($subscriptions['trialing'])->toBe(2);

    // The figure is the one the subscriptions tab shows for the same filter.
    $listed = $this->actingAs($admin)
        ->getJson('/admin/subscriptions?status=active&source=paid')
        ->assertSuccessful()
        ->json('meta.total');
    expect($listed)->toBe($subscriptions['paying']);
});

it('reports attribution coverage instead of drawing everything as one unknown channel', function () {
    $admin = overviewAdmin();

    User::factory()->count(2)->create(['acquisition_channel' => 'organic']);
    User::factory()->create(['acquisition_channel' => 'paid']);
    User::factory()->create(['acquisition_channel' => null]);
    User::factory()->create(['acquisition_channel' => '']);
    // Outside the 30-day cohort.
    User::factory()->create(['acquisition_channel' => 'social', 'created_at' => now()->subDays(45)]);

    $acquisition = overviewPayload($this->actingAs($admin))['acquisition'];

    expect($acquisition['by_channel'])->toBe([
        ['key' => 'organic', 'count' => 2],
        ['key' => 'paid', 'count' => 1],
    ])
        ->and($acquisition['tracked'])->toBe(3)
        ->and($acquisition['untracked'])->toBe(2)
        ->and($acquisition['total'])->toBe(5);
});

it('returns a zero-filled daily sign-up series on business-day boundaries', function () {
    // 09:00 in Jerusalem on a fixed winter day (UTC+2), so "today" cannot be
    // ambiguous. `created_at` is written as a naive value, so the fixtures are
    // expressed in UTC — which is exactly the axis the bucketing has to shift.
    Carbon::setTestNow(Carbon::parse('2026-03-12 09:00:00', 'Asia/Jerusalem'));
    $admin = overviewAdmin();

    // 08:00 Jerusalem today.
    User::factory()->count(2)->create(['created_at' => Carbon::parse('2026-03-12 06:00:00', 'UTC')]);
    // 14:00 Jerusalem yesterday.
    User::factory()->create(['created_at' => Carbon::parse('2026-03-11 12:00:00', 'UTC')]);
    // 00:30 Jerusalem today — a UTC-bucketed series would file it yesterday.
    User::factory()->create(['created_at' => Carbon::parse('2026-03-11 22:30:00', 'UTC')]);

    $series = overviewPayload($this->actingAs($admin))['users']['timeseries'];

    expect($series)->toHaveCount(30);
    expect(Carbon::parse($series[0]['date'])->toDateString())->toBe('2026-02-11');
    expect(Carbon::parse($series[29]['date'])->toDateString())->toBe('2026-03-12');
    expect($series[28]['count'])->toBe(1);
    expect($series[29]['count'])->toBe(3);
    expect(array_sum(array_column($series, 'count')))->toBe(4);

    Carbon::setTestNow();
});

it('answers with zeroes rather than nulls on a brand new instance', function () {
    $admin = overviewAdmin();

    $payload = overviewPayload($this->actingAs($admin));

    expect($payload['users'])->toMatchArray([
        'total' => 1,
        'blocked' => 0,
        'new_7d' => 0,
        'previous_7d' => 0,
    ])
        ->and($payload['forms'])->toMatchArray(['total' => 0, 'active' => 0, 'trashed' => 0])
        ->and($payload['submissions']['total'])->toBe(0)
        ->and($payload['subscriptions']['total'])->toBe(0)
        ->and($payload['subscriptions']['attention'])->toBe(0)
        ->and($payload['subscriptions']['by_state'])->toBe([])
        ->and($payload['audit']['last_24h'])->toBe(0)
        ->and($payload['acquisition'])->toMatchArray(['total' => 0, 'tracked' => 0, 'untracked' => 0])
        ->and($payload['unavailable'])->toBe([])
        ->and(array_sum(array_column($payload['users']['timeseries'], 'count')))->toBe(0);
});

it('keeps the working sections when one of them blows up', function () {
    $admin = overviewAdmin();

    // Stands in for a section whose storage is unreachable. Everything else
    // has to survive it: an operator losing the billing widget must not also
    // lose the user counts.
    DB::statement('DROP TABLE subscriptions');

    $payload = $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful()->json();

    expect($payload['subscriptions'])->toBeNull()
        ->and($payload['unavailable'])->toBe(['subscriptions'])
        ->and($payload['users']['total'])->toBe(1)
        ->and($payload['audit'])->not->toBeNull();
});

it('stays within a flat aggregate query budget as the data grows', function () {
    $admin = overviewAdmin();
    $workspace = createUserWorkspace($admin);
    User::factory()->count(30)->create();
    $form = createForm($admin, $workspace, ['properties' => []]);
    for ($i = 0; $i < 10; $i++) {
        overviewSubmission($form, FormSubmission::STATUS_COMPLETED);
    }

    $queries = [];
    DB::listen(function ($query) use (&$queries) {
        $queries[] = $query->sql;
    });

    $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful();

    // The budget's point is that it does not scale with rows: a regression to
    // one `count()` per metric, or to walking a table in PHP, lands past it.
    // One aggregate per section; the discount-request queue added the 13th.
    expect(count($queries))->toBeLessThanOrEqual(13);

    foreach ($queries as $sql) {
        expect($sql)->not->toContain('select * from "forms"');
        expect($sql)->not->toContain('select * from "users"');
        expect($sql)->not->toContain('select * from "form_submissions"');
    }
});
