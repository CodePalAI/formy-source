<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\AdminAlert;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\Forms\FormStatistic;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\FormView;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiFailure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;

/**
 * The sections added to make the console answer questions it previously could
 * not: how many of the people who *opened* a form finished it, which accounts
 * are generating the load, what is failing quietly, and which financial
 * outcomes remain unmeasured.
 *
 * The view assertions carry most of the weight here. Views live in two tables
 * — recent rows in `form_views`, everything older folded into the
 * `form_statistics` rollup by an hourly command that deletes what it folds —
 * so a total that reads only one of them is wrong by however long ago the
 * cleanup last ran, and nothing else in the payload would show it.
 */
beforeEach(function () {
    Cache::flush();
});

function engagementAdmin(): User
{
    Config::set('opnform.admin_emails', ['engagement-admin@example.com']);
    Config::set('opnform.moderator_emails', ['engagement-admin@example.com']);

    return User::factory()->create([
        'email' => 'engagement-admin@example.com',
        'created_at' => Carbon::now()->subYears(3),
    ]);
}

function engagementForm(string $title = 'Contact us'): Form
{
    $owner = User::factory()->create();
    $workspace = Workspace::factory()->create(['name' => 'Acme']);
    $owner->workspaces()->sync([$workspace->id => ['role' => 'admin']]);

    return Form::factory()->create([
        'workspace_id' => $workspace->id,
        'creator_id' => $owner->id,
        'properties' => [],
        'title' => $title,
    ]);
}

/**
 * `form_views` has no factory and guards `form_id`, so rows are written
 * directly. Backdating matters: a view recorded "now" lands in today's bucket
 * and several of these assertions are about yesterday.
 */
function recordViews(Form $form, int $count, Carbon $at): void
{
    for ($index = 0; $index < $count; $index++) {
        FormView::query()->forceCreate([
            'form_id' => $form->id,
            'created_at' => $at,
            'updated_at' => $at,
        ]);
    }
}

/**
 * `created_at` is guarded on FormSubmission, so backdating needs a force-write
 * — the same dance the trends tests do.
 */
function recordSubmissions(Form $form, int $count, string $status, Carbon $at): void
{
    for ($index = 0; $index < $count; $index++) {
        FormSubmission::query()->forceCreate([
            'form_id' => $form->id,
            'data' => [],
            'status' => $status,
            'created_at' => $at,
            'updated_at' => $at,
        ]);
    }
}

function engagementSummary(User $admin, string $query = 'range=30d'): array
{
    return test()->actingAs($admin)
        ->getJson("/admin/analytics/summary?{$query}")
        ->assertSuccessful()
        ->json();
}

it('counts views from both the live table and the rollup', function () {
    $admin = engagementAdmin();
    $form = engagementForm();

    // Three views the cleanup has not folded in yet...
    recordViews($form, 3, Carbon::now()->subDay());

    // ...and seven it already folded into an earlier rollup row.
    FormStatistic::create([
        'form_id' => $form->id,
        'date' => Carbon::now()->subDays(2)->toDateString(),
        'data' => ['views' => 7, 'submissions' => 0],
    ]);

    $payload = engagementSummary($admin);

    expect($payload['conversion']['views'])->toBe(10)
        ->and($payload['conversion']['views_total'])->toBe(10);
});

it('reports a completion rate against views, and withholds it when nothing was observed', function () {
    $admin = engagementAdmin();
    $form = engagementForm();

    recordViews($form, 10, Carbon::now()->subDay());
    recordSubmissions($form, 4, FormSubmission::STATUS_COMPLETED, Carbon::now()->subDay());
    recordSubmissions($form, 2, FormSubmission::STATUS_PARTIAL, Carbon::now()->subDay());

    $conversion = engagementSummary($admin)['conversion'];

    expect($conversion['views'])->toBe(10)
        ->and($conversion['completed'])->toBe(4)
        ->and($conversion['partial'])->toBe(2)
        ->and($conversion['starts'])->toBe(6)
        ->and($conversion['completion_rate'])->toBe(0.4)
        // Abandonment is measured against journeys started, not against views.
        ->and($conversion['abandon_rate'])->toBeGreaterThan(0.33)
        ->and($conversion['abandon_rate'])->toBeLessThan(0.34);
});

it('returns a null completion rate rather than a confident zero when there are no views', function () {
    $admin = engagementAdmin();

    $conversion = engagementSummary($admin)['conversion'];

    expect($conversion['views'])->toBe(0)
        ->and($conversion['completion_rate'])->toBeNull()
        ->and($conversion['abandon_rate'])->toBeNull();
});

it('ranks the busiest forms and workspaces by completed responses', function () {
    $admin = engagementAdmin();
    $busy = engagementForm();
    $quiet = engagementForm('Feedback');

    recordSubmissions($busy, 5, FormSubmission::STATUS_COMPLETED, Carbon::now()->subDay());
    recordSubmissions($quiet, 2, FormSubmission::STATUS_COMPLETED, Carbon::now()->subDay());
    // A partial must not buy its way up the ranking.
    recordSubmissions($quiet, 9, FormSubmission::STATUS_PARTIAL, Carbon::now()->subDay());

    $top = engagementSummary($admin)['top'];

    expect($top['forms'][0]['key'])->toBe((string) $busy->id)
        ->and($top['forms'][0]['count'])->toBe(5)
        ->and($top['forms'][0]['label'])->toBe('Contact us')
        ->and($top['forms'][1]['key'])->toBe((string) $quiet->id)
        ->and($top['forms'][1]['count'])->toBe(2)
        ->and($top['workspaces'][0]['count'])->toBe(5);
});

it('keeps integration health inside the retention horizon and says so', function () {
    $admin = engagementAdmin();

    // 90 days reaches far past the fortnight the events survive.
    $health = engagementSummary($admin, 'range=90d')['health']['integrations'];

    expect($health['truncated'])->toBeTrue()
        ->and($health['retention_days'])->toBe(14)
        ->and(Carbon::parse($health['window_start'])->greaterThan(Carbon::now()->subDays(15)))->toBeTrue();

    // A window inside the horizon is reported as-is.
    $shortHealth = engagementSummary($admin, 'range=7d')['health']['integrations'];
    expect($shortHealth['truncated'])->toBeFalse();
});

it('excludes still-running AI jobs from the failure rate', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();

    foreach ([
        AiFormCompletion::STATUS_COMPLETED,
        AiFormCompletion::STATUS_COMPLETED,
        AiFormCompletion::STATUS_COMPLETED,
        AiFormCompletion::STATUS_FAILED,
    ] as $status) {
        AiFormCompletion::query()->forceCreate([
            'user_id' => $user->id,
            'type' => AiFormCompletion::TYPE_FORM,
            'status' => $status,
            'form_prompt' => 'prompt',
            'ip' => '127.0.0.1',
            'created_at' => Carbon::now()->subDay(),
        ]);
    }

    // A queued job is not a failure; it must not move the rate.
    AiFormCompletion::query()->forceCreate([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FIELDS,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => 'prompt',
        'ip' => '127.0.0.1',
        'created_at' => Carbon::now()->subDay(),
    ]);

    $ai = engagementSummary($admin)['health']['ai'];

    expect($ai['total'])->toBe(5)
        ->and($ai['completed'])->toBe(3)
        ->and($ai['failed'])->toBe(1)
        ->and($ai['failure_rate'])->toBe(0.25);
});

it('says why AI requests failed, day by day, and whether the provider is refusing the account now', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();
    $at = fn (int $daysAgo) => Carbon::now('Asia/Jerusalem')->subDays($daysAgo)->setTime(12, 0)->utc();

    foreach ([
        [2, AiFormCompletion::STATUS_COMPLETED, null],
        [2, AiFormCompletion::STATUS_FAILED, AiFailure::UNAVAILABLE],
        [2, AiFormCompletion::STATUS_FAILED, AiFailure::UNAVAILABLE],
        [1, AiFormCompletion::STATUS_FAILED, AiFailure::BUSY],
        [1, AiFormCompletion::STATUS_COMPLETED, null],
        // From before failures were sorted by kind.
        [20, AiFormCompletion::STATUS_FAILED, null],
    ] as [$daysAgo, $status, $code]) {
        AiFormCompletion::query()->forceCreate([
            'user_id' => $user->id,
            'type' => AiFormCompletion::TYPE_FORM,
            'status' => $status,
            'error_code' => $code,
            'form_prompt' => 'prompt',
            'ip' => '127.0.0.1',
            'created_at' => $at($daysAgo),
        ]);
    }

    $ai = engagementSummary($admin)['health']['ai'];

    expect(collect($ai['by_error_code'])->pluck('count', 'key')->all())->toBe([
        AiFailure::UNAVAILABLE => 2,
        AiFailure::BUSY => 1,
        'unclassified' => 1,
    ]);

    // Only the last fourteen days, newest first.
    expect($ai['daily'])->toHaveCount(2)
        ->and($ai['daily'][0])->toBe([
            'date' => Carbon::now('Asia/Jerusalem')->subDay()->toDateString(),
            'total' => 2,
            'completed' => 1,
            'failed' => 1,
            'codes' => [AiFailure::BUSY => 1],
        ])
        ->and($ai['daily'][1]['codes'])->toBe([AiFailure::UNAVAILABLE => 2])
        ->and($ai['provider'])->toBe(['unavailable' => false, 'unavailable_since' => null, 'probe' => null]);

    // Live: the cached summary still reports an outage that began after it.
    AiFailure::note(new \RuntimeException('no credit'), AiFailure::UNAVAILABLE);
    AiFailure::recordProbe(AiFailure::UNAVAILABLE);

    $provider = engagementSummary($admin)['health']['ai']['provider'];

    expect($provider['unavailable'])->toBeTrue()
        ->and($provider['unavailable_since'])->not->toBeNull()
        ->and($provider['probe']['outcome'])->toBe(AiFailure::UNAVAILABLE);
});

/**
 * Record one finished chat turn.
 *
 * `result` is a json column with no model cast, so it is encoded here by hand.
 * An array assigned through `update()` survives — the query grammar encodes
 * array bindings on update — but the same array through `create()` reaches
 * PDO raw and Postgres rejects `Array` as json. Encoding explicitly keeps this
 * helper honest about what is stored either way.
 *
 * `$changes` and `$proposals` mirror the real job's payload. They are what
 * decides whether a turn touched the form, and they are recorded whether or not
 * a refund was given — which is the whole point, since refunds stop at a cap.
 */
function chatTurn(
    User $user,
    ?string $summary,
    ?string $refundReason = null,
    array $changes = [],
    array $proposals = [],
    ?Carbon $at = null
): void {
    $at ??= Carbon::now()->subDay();

    AiFormCompletion::query()->forceCreate([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'form_prompt' => 'prompt',
        'ip' => '127.0.0.1',
        'result' => $summary === null ? null : json_encode([
            'summary' => $summary,
            'changes' => $changes,
            'proposals' => $proposals,
        ]),
        'refund_reason' => $refundReason,
        'refunded_at' => $refundReason === null ? null : Carbon::now()->subDay(),
        'created_at' => $at,
    ]);
}

/**
 * A turn that answered and left the form alone, at a chosen moment.
 */
function fruitlessTurnAt(User $user, Carbon $at): void
{
    chatTurn($user, 'הסבר בלבד.', null, [], [], $at);
}

/**
 * A turn that did the work, at a chosen moment.
 */
function productiveTurnAt(User $user, Carbon $at): void
{
    chatTurn($user, 'שיניתי את השדה.', null, [['type' => 'update']], [], $at);
}

it('counts the chat turns that ended by handing the owner to a human', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();

    // Did the work it was asked for.
    chatTurn($user, 'הוספתי שדה טלפון.', null, [['type' => 'add']]);
    // Answered a question and left the form alone: refunded, no handover.
    chatTurn($user, 'הטופס אוסף שם, טלפון ודוא״ל.', AiFormCompletion::REFUND_REASON_NO_CHANGE);
    // Reached the edge of what it knows and said so.
    chatTurn($user, 'אין לי את התשובה. כתבו ל-support@formy.co.il.', AiFormCompletion::REFUND_REASON_NO_CHANGE);
    // Both at once — edited *and* pointed at support for the rest. This is why
    // the three counters overlap instead of partitioning.
    chatTurn($user, 'שיניתי את השדה. לשאלת החיוב כתבו ל-support@formy.co.il.', null, [['type' => 'update']]);
    // A turn with no result recorded must not blow up the classifier.
    chatTurn($user, null);

    // Neither a chat turn nor a completed one: both must stay out.
    AiFormCompletion::query()->forceCreate([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM,
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'form_prompt' => 'prompt',
        'ip' => '127.0.0.1',
        'result' => json_encode(['summary' => 'support@formy.co.il']),
        'created_at' => Carbon::now()->subDay(),
    ]);
    AiFormCompletion::query()->forceCreate([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'status' => AiFormCompletion::STATUS_FAILED,
        'form_prompt' => 'prompt',
        'ip' => '127.0.0.1',
        'created_at' => Carbon::now()->subDay(),
    ]);

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    expect($chat['turns'])->toBe(5)
        ->and($chat['answered_only'])->toBe(2)
        ->and($chat['answered_only_rate'])->toBe(0.4)
        ->and($chat['handed_off'])->toBe(2)
        ->and($chat['handed_off_rate'])->toBe(0.4);
});

it('keeps counting turns that changed nothing after the refund cap stops paying them back', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();

    // The no-change refund is capped at six per owner per month. Past that the
    // turn is still charged and `refund_reason` is left null — so a metric read
    // from the refund column stops seeing an owner at exactly the point they
    // have asked seven fruitless questions, which is the point they are most
    // worth seeing. The founding incident was four in nine minutes; a bad month
    // clears the cap easily.
    foreach (range(1, 6) as $ignored) {
        chatTurn($user, 'הסבר בלבד.', AiFormCompletion::REFUND_REASON_NO_CHANGE);
    }
    chatTurn($user, 'שוב הסבר, בלי החזר.');
    chatTurn($user, 'ושוב.');

    // A turn holding a proposal is not a turn that went nowhere: it produced
    // work and is waiting on a decision. Empty changes alone must not count it.
    chatTurn($user, 'אפשר לשנות את שם הטופס?', null, [], [['type' => 'rename']]);

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    expect($chat['turns'])->toBe(9)
        ->and($chat['answered_only'])->toBe(8);
});

it('survives a turn whose result is the wrong shape entirely', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();

    chatTurn($user, 'הסבר בלבד.');

    // Asking the database for the length of this would raise "cannot get array
    // length of a scalar" on Postgres and take the entire dashboard down —
    // cached, so it would stay down. One malformed row must cost one row, not
    // every panel on the page.
    AiFormCompletion::query()->forceCreate([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'form_prompt' => 'prompt',
        'ip' => '127.0.0.1',
        'result' => json_encode(['summary' => 'x', 'changes' => 'oops', 'proposals' => []]),
        'created_at' => Carbon::now()->subDay(),
    ]);
    // Not json at all.
    AiFormCompletion::query()->forceCreate([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'form_prompt' => 'prompt',
        'ip' => '127.0.0.1',
        'result' => json_encode('a bare string'),
        'created_at' => Carbon::now()->subDay(),
    ]);

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    // All three are turns; only the well-formed one is claimed as no-change.
    expect($chat['turns'])->toBe(3)
        ->and($chat['answered_only'])->toBe(1);
});

it('tells a run of fruitless turns apart from the same number scattered about', function () {
    $admin = engagementAdmin();
    $base = Carbon::now()->subDay()->startOfHour();

    // One owner in the shape of the founding incident: three fruitless turns
    // minutes apart, rewording the same question.
    $drowning = User::factory()->create();
    fruitlessTurnAt($drowning, $base->copy());
    fruitlessTurnAt($drowning, $base->copy()->addMinutes(3));
    fruitlessTurnAt($drowning, $base->copy()->addMinutes(9));

    // Three other owners, one fruitless turn each. Identical `answered_only`
    // contribution, completely different situation: these are people asking a
    // question and getting an answer, which is the feature working.
    foreach (range(1, 3) as $ignored) {
        fruitlessTurnAt(User::factory()->create(), $base->copy()->addMinutes(20));
    }

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    // Six fruitless turns either way — the counter that matters is the run.
    expect($chat['answered_only'])->toBe(6)
        ->and($chat['stuck_runs'])->toBe(1)
        ->and($chat['stuck_owners'])->toBe(1);
});

it('does not read three questions across three weeks as one struggle', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();
    $base = Carbon::now()->subMonth();

    fruitlessTurnAt($user, $base->copy());
    fruitlessTurnAt($user, $base->copy()->addDays(7));
    fruitlessTurnAt($user, $base->copy()->addDays(14));

    $chat = engagementSummary($admin, 'range=90d')['health']['ai']['chat'];

    expect($chat['answered_only'])->toBe(3)
        ->and($chat['stuck_runs'])->toBe(0);
});

it('lets a turn that did the work end the run', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();
    $base = Carbon::now()->subDay()->startOfHour();

    fruitlessTurnAt($user, $base->copy());
    fruitlessTurnAt($user, $base->copy()->addMinutes(2));
    // Recovered. Whatever went before, they are no longer stuck.
    productiveTurnAt($user, $base->copy()->addMinutes(4));
    fruitlessTurnAt($user, $base->copy()->addMinutes(6));

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    // Three fruitless turns inside half an hour, and still no run: without the
    // break this would count one, which would be a lie about what happened.
    expect($chat['answered_only'])->toBe(3)
        ->and($chat['stuck_runs'])->toBe(0);
});

it('counts one long struggle once rather than once per further attempt', function () {
    $admin = engagementAdmin();
    $user = User::factory()->create();
    $base = Carbon::now()->subDay()->startOfHour();

    foreach (range(0, 5) as $step) {
        fruitlessTurnAt($user, $base->copy()->addMinutes($step * 2));
    }

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    // Six in a row is one bad afternoon, not four overlapping ones.
    expect($chat['answered_only'])->toBe(6)
        ->and($chat['stuck_runs'])->toBe(1)
        ->and($chat['stuck_owners'])->toBe(1);
});

it('counts two owners stuck separately as two runs', function () {
    $admin = engagementAdmin();
    $base = Carbon::now()->subDay()->startOfHour();

    foreach (range(1, 2) as $ignored) {
        $user = User::factory()->create();
        foreach (range(0, 2) as $step) {
            fruitlessTurnAt($user, $base->copy()->addMinutes($step));
        }
    }

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    expect($chat['stuck_runs'])->toBe(2)
        ->and($chat['stuck_owners'])->toBe(2);
});

it('follows the configured support mailbox rather than a hard-coded address', function () {    // The prompt renders the mailbox from this same config key. If the address
    // moves and the classifier does not follow it, the metric silently reads
    // zero handovers — which is indistinguishable from an assistant that has
    // stopped needing to hand over, and is the more flattering reading.
    Config::set('formy.support_email', 'help@example.test');

    $admin = engagementAdmin();
    $user = User::factory()->create();

    // Asymmetric on purpose. One turn per address would count 1 whether the
    // classifier reads config or has the old default baked in, so the test
    // would pass while protecting nothing.
    chatTurn($user, 'אין לי את התשובה. כתבו ל-help@example.test.');
    chatTurn($user, 'לא ידוע לי. פנו ל-help@example.test.');
    chatTurn($user, 'אין לי את התשובה. כתבו ל-support@formy.co.il.');

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    expect($chat['turns'])->toBe(3)
        ->and($chat['handed_off'])->toBe(2);
});

it('reports no handover rate at all when there were no chat turns', function () {
    $admin = engagementAdmin();

    $chat = engagementSummary($admin)['health']['ai']['chat'];

    // Null, not zero. "Nobody asked" and "nobody was turned away" are different
    // facts, and a zero here would read as the assistant answering everything.
    expect($chat['turns'])->toBe(0)
        ->and($chat['answered_only_rate'])->toBeNull()
        ->and($chat['handed_off_rate'])->toBeNull();
});

it('keeps an empty local billing population distinct from measured zero net revenue', function () {
    $admin = engagementAdmin();

    $summary = engagementSummary($admin);
    $revenue = $summary['revenue'];

    expect($revenue['subscription_entitlements']['source_rows'])->toBe(0)
        ->and($revenue['transactions']['source_rows'])->toBe(0)
        ->and($revenue['financial_outcomes']['net_mrr']['value'])->toBeNull()
        ->and($revenue['financial_outcomes']['net_mrr']['status'])->toBe('unavailable')
        ->and($revenue['financial_outcomes']['net_retained_revenue']['value'])->toBeNull()
        ->and($revenue)->not->toHaveKey('new_mrr')
        ->and($revenue)->not->toHaveKey('churn_rate');
});

it('groups sign-up cohorts by month and flags the one still forming', function () {
    $admin = engagementAdmin();

    User::factory()->count(2)->create(['created_at' => Carbon::now()->subMonths(2)->startOfMonth()->addDays(3)]);
    User::factory()->create([
        'created_at' => Carbon::now()->subMonths(2)->startOfMonth()->addDays(4),
        'last_seen_at' => Carbon::now()->subDays(2),
    ]);

    $cohorts = engagementSummary($admin)['cohorts'];

    expect($cohorts['granularity'])->toBe('month')
        ->and($cohorts['items'])->toHaveCount(12)
        ->and($cohorts['items'][11]['partial'])->toBeTrue();

    $target = collect($cohorts['items'])
        ->firstWhere('cohort', Carbon::now()->subMonths(2)->format('Y-m'));

    expect($target['users'])->toBe(3)
        ->and($target['active_30d'])->toBe(1)
        ->and($target['retention'])->toBeGreaterThan(0.33)
        ->and($target['retention'])->toBeLessThan(0.34);
});

it('honours a hand-picked window and compares it with the one before it', function () {
    $admin = engagementAdmin();

    $from = Carbon::now()->subDays(20)->toDateString();
    $to = Carbon::now()->subDays(11)->toDateString();

    // Inside the chosen window.
    User::factory()->count(3)->create(['created_at' => Carbon::now()->subDays(15)]);
    // Outside it, and after it — must not be counted.
    User::factory()->count(4)->create(['created_at' => Carbon::now()->subDays(2)]);

    $payload = engagementSummary($admin, "range=custom&from={$from}&to={$to}");

    expect($payload['range'])->toBe('custom')
        ->and($payload['period']['custom'])->toBeTrue()
        ->and($payload['period']['comparison_available'])->toBeTrue()
        ->and($payload['signups']['total_in_range'])->toBe(3);
});

it('rejects a custom range that is longer than the cap', function () {
    $admin = engagementAdmin();

    test()->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=custom&from=2000-01-01&to=' . Carbon::now()->toDateString())
        ->assertStatus(422);
});

it('caches each custom window separately', function () {
    $admin = engagementAdmin();

    $firstFrom = Carbon::now()->subDays(20)->toDateString();
    $firstTo = Carbon::now()->subDays(11)->toDateString();
    User::factory()->count(3)->create(['created_at' => Carbon::now()->subDays(15)]);

    $first = engagementSummary($admin, "range=custom&from={$firstFrom}&to={$firstTo}");
    expect($first['signups']['total_in_range'])->toBe(3);

    // A different window must not be served the first one's cached answer.
    $secondFrom = Carbon::now()->subDays(5)->toDateString();
    $secondTo = Carbon::now()->toDateString();
    $second = engagementSummary($admin, "range=custom&from={$secondFrom}&to={$secondTo}");

    expect($second['period']['start_at'])->not->toBe($first['period']['start_at']);
});

/**
 * The overview's job is to answer "is anything on fire" in a glance. A queue
 * that needs a human is the most literal possible instance of that question,
 * so these pin down that the moderation backlog reaches the dashboard at all —
 * and that its numbers are the same ones the alerts tab shows.
 */
it('publishes the moderation queue on the overview', function () {
    $admin = engagementAdmin();
    $subject = User::factory()->create();

    AdminAlert::query()->forceCreate([
        'type' => AdminAlert::TYPE_SPAM_FORM,
        'severity' => AdminAlert::SEVERITY_CRITICAL,
        'user_id' => $subject->id,
        'title' => 'Suspected spam',
        'created_at' => Carbon::now()->subHours(2),
        'updated_at' => Carbon::now()->subHours(2),
    ]);

    AdminAlert::query()->forceCreate([
        'type' => AdminAlert::TYPE_SPAM_EMAIL_INTEGRATION,
        'severity' => AdminAlert::SEVERITY_WARNING,
        'user_id' => $subject->id,
        'title' => 'Handled already',
        'acknowledged_at' => Carbon::now()->subHour(),
        'created_at' => Carbon::now()->subHours(3),
        'updated_at' => Carbon::now()->subHours(3),
    ]);

    $overview = test()->actingAs($admin)->getJson('/admin/overview')->assertSuccessful()->json();

    expect($overview['alerts']['total'])->toBe(2)
        // Only the unhandled one is outstanding work.
        ->and($overview['alerts']['unacknowledged'])->toBe(1)
        ->and($overview['alerts']['critical'])->toBe(1)
        ->and($overview['alerts']['last_24h'])->toBe(2);

    // The dashboard badge and the alerts tab must never disagree.
    $stats = test()->actingAs($admin)->getJson('/admin/alerts/summary')->assertSuccessful()->json();
    expect($overview['alerts'])->toBe($stats);
});

it('puts the view-to-response loop on the overview', function () {
    $admin = engagementAdmin();
    $form = engagementForm();

    recordViews($form, 8, Carbon::now()->subDays(2));
    recordSubmissions($form, 2, FormSubmission::STATUS_COMPLETED, Carbon::now()->subDays(2));
    recordSubmissions($form, 1, FormSubmission::STATUS_PARTIAL, Carbon::now()->subDays(2));

    $engagement = test()->actingAs($admin)->getJson('/admin/overview')
        ->assertSuccessful()
        ->json('engagement');

    expect($engagement['views_7d'])->toBe(8)
        ->and($engagement['views_total'])->toBe(8)
        ->and($engagement['submissions_7d'])->toBe(2)
        ->and($engagement['partial_7d'])->toBe(1)
        ->and($engagement['completion_rate_7d'])->toBe(0.25);
});

it('serves the overview from cache until a refresh is asked for', function () {
    $admin = engagementAdmin();

    $first = test()->actingAs($admin)->getJson('/admin/overview')->assertSuccessful()->json();

    // A sign-up that lands after the payload was cached must not appear until
    // the cache turns over — which is the whole point of caching it.
    User::factory()->create(['created_at' => Carbon::now()]);

    $cached = test()->actingAs($admin)->getJson('/admin/overview')->assertSuccessful()->json();
    expect($cached['users']['total'])->toBe($first['users']['total'])
        ->and($cached['generated_at'])->toBe($first['generated_at']);

    // ...and the refresh button is the one-click answer to "is this stale?".
    $fresh = test()->actingAs($admin)->getJson('/admin/overview?refresh=1')->assertSuccessful()->json();
    expect($fresh['users']['total'])->toBe($first['users']['total'] + 1);
});

it('rates signing on delivery failures, not on declines, and ignores superseded passes', function () {
    $admin = engagementAdmin();
    $form = engagementForm();

    $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);

    $order = 0;
    $participant = function (string $status, ?Carbon $viewedAt = null) use ($submission, &$order) {
        DB::table('form_submission_participants')->insert([
            'form_submission_id' => $submission->id,
            'routing_order' => ++$order,
            'action' => 'sign',
            'email' => "signer{$order}@example.test",
            'status' => $status,
            'first_viewed_at' => $viewedAt,
            'created_at' => Carbon::now()->subDay(),
            'updated_at' => Carbon::now()->subDay(),
        ]);
    };

    $participant(FormSubmissionParticipant::STATUS_COMPLETED, Carbon::now()->subDay());
    $participant(FormSubmissionParticipant::STATUS_COMPLETED, Carbon::now()->subDay());
    $participant(FormSubmissionParticipant::STATUS_DECLINED);
    $participant(FormSubmissionParticipant::STATUS_BOUNCED);
    // An earlier pass of a document that was sent round again. Counting it
    // would put the same journey in the denominator twice.
    $participant(FormSubmissionParticipant::STATUS_SUPERSEDED);

    $signing = engagementSummary($admin)['health']['signing'];

    expect($signing['available'])->toBeTrue()
        ->and($signing['total'])->toBe(4)
        ->and($signing['completed'])->toBe(2)
        ->and($signing['declined'])->toBe(1)
        ->and($signing['bounced'])->toBe(1)
        ->and($signing['viewed'])->toBe(2)
        ->and($signing['completion_rate'])->toBe(0.5)
        // A decline is a person's decision; only the undeliverable one stalls.
        ->and($signing['stalled_rate'])->toBe(0.25);
});

/**
 * Views survive only as per-day totals, so the funnel always answers for whole
 * days. Two things have to hold for that to be readable rather than misleading:
 * the window it reports must be in the same frame as the daily series it ships,
 * and the comparison window must not overlap it.
 */
it('reports the funnel window as plain days matching the series it ships', function () {
    $admin = engagementAdmin();
    $form = engagementForm();
    recordViews($form, 4, Carbon::now()->subDay());

    $conversion = engagementSummary($admin, 'range=7d')['conversion'];

    expect($conversion['window_start'])->toMatch('/^\d{4}-\d{2}-\d{2}$/')
        ->and($conversion['window_end'])->toMatch('/^\d{4}-\d{2}-\d{2}$/')
        // The stated window is exactly the span the daily series covers, so the
        // header cannot name a day the chart does not draw.
        ->and($conversion['daily'][0]['date'])->toBe($conversion['window_start'])
        ->and(end($conversion['daily'])['date'])->toBe($conversion['window_end'])
        // ...and the series adds up to the headline it sits under.
        ->and(collect($conversion['daily'])->sum('views'))->toBe($conversion['views']);
});

it('never counts a day in both the funnel window and its comparison', function () {
    $admin = engagementAdmin();

    // 24h is hour-bucketed, so its start is a whole hour rather than midnight —
    // the case where snapping each window independently overlaps by a day.
    foreach (['24h', '3d', '7d', '30d'] as $range) {
        $conversion = engagementSummary($admin, "range={$range}")['conversion'];
        $previous = $conversion['previous'];

        expect($previous)->not->toBeNull();

        $currentFrom = Carbon::parse($conversion['window_start']);
        $currentTo = Carbon::parse($conversion['window_end']);
        $previousFrom = Carbon::parse($previous['window_start']);
        $previousTo = Carbon::parse($previous['window_end']);

        // Adjacent, not overlapping: the comparison ends the day before.
        expect($previousTo->lessThan($currentFrom))->toBeTrue(
            "[{$range}] comparison window ends {$previousTo->toDateString()}, " .
            "which is not before {$currentFrom->toDateString()}"
        );
        expect($previousTo->copy()->addDay()->toDateString())->toBe($currentFrom->toDateString());

        // ...and of equal length, or the two totals are not comparable.
        expect($previousFrom->diffInDays($previousTo))->toBe($currentFrom->diffInDays($currentTo));
    }
});

it('counts a view in exactly one of the two comparison windows', function () {
    $admin = engagementAdmin();
    $form = engagementForm();

    $conversion = engagementSummary($admin, 'range=24h')['conversion'];
    $boundary = Carbon::parse($conversion['window_start']);

    // A view on the current window's first day belongs to the current window
    // only. Before the fix this day sat in both, and the trend read flat.
    recordViews($form, 6, $boundary->copy()->addHours(9));

    Cache::flush();
    $fresh = engagementSummary($admin, 'range=24h')['conversion'];

    expect($fresh['views'])->toBe(6)
        ->and($fresh['previous']['views'])->toBe(0);
});
