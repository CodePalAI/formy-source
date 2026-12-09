<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\AggregatesFormEngagement;
use App\Http\Controllers\Controller;
use App\Models\AdminAlert;
use App\Models\AdminAuditLog;
use App\Models\Billing\Subscription;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiFailure;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Billing\BillingSource;
use App\Service\Billing\SubscriptionState;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Operational overview for the Formy backoffice — the landing screen an
 * operator reads every morning to answer two questions: is the business
 * healthy, and is anything on fire.
 *
 * Design notes that matter when changing this file:
 *
 * - **One round-trip.** The page used to also call `/admin/analytics/summary`
 *   just to draw a sign-up sparkline and a channel donut, paying for MRR,
 *   funnel and retention aggregates it threw away. Everything the overview
 *   renders is produced here instead.
 * - **One query per table.** Each block is a single row of conditional
 *   aggregates rather than one `count()` per number, so adding a metric to an
 *   existing block is free. Portable across pgsql (prod) and sqlite (tests).
 * - **Windows are trailing, and say so.** Every `*_24h` / `*_7d` / `*_30d`
 *   figure is a rolling window ending now, measured on the absolute clock
 *   ({@see ago()}): a week is 168 hours even across a clock change, which
 *   makes them timezone-proof. Only the daily sign-up series and the
 *   engagement week need calendar boundaries, and they take them from the
 *   business timezone rather than the (UTC) app timezone.
 * - **Comparisons ship with the numbers.** `previous_*` is the immediately
 *   preceding window of the same length, so the client never has to guess a
 *   baseline (and never divides by an unknown zero).
 * - **A broken block must not blank the page.** Each section is resolved
 *   behind `section()`: a failure is reported, that key comes back `null`
 *   and its name is listed under `unavailable`, and the rest still renders.
 */
class OverviewController extends Controller
{
    use AggregatesFormEngagement;

    /**
     * Calendar boundaries for the sign-up series follow the business day,
     * not UTC — otherwise "today" flips three hours late for the people
     * reading the chart. Matches AnalyticsController so the two tabs agree.
     */
    private const TIMEZONE = 'Asia/Jerusalem';

    private const TREND_DAYS = 30;

    /**
     * The overview is the console's landing page: every admin hits it, often
     * several times an hour, and it fans out into ~20 aggregates over the
     * largest tables in the schema. Uncached that is a self-inflicted load
     * spike that grows with the customer base.
     *
     * A minute is short enough that an operator acting on what they see is
     * acting on current data, and long enough to collapse a burst of reloads
     * (and every open tab) onto one pass. The refresh button bypasses it, so
     * "is it stale?" always has a one-click answer.
     */
    private const CACHE_TTL_SECONDS = 60;

    private const CACHE_KEY = 'admin:overview:v3';

    public function __construct()
    {
        // Admin-only — the full backoffice intentionally excludes the
        // broader moderator role. Per-user support actions live under
        // the existing `/moderator/*` surface (which admins also satisfy
        // via the `moderator` accessor on User).
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        if ($request->boolean('refresh')) {
            $payload = $this->build();
            Cache::put(self::CACHE_KEY, $payload, self::CACHE_TTL_SECONDS);
        } else {
            $payload = Cache::remember(self::CACHE_KEY, self::CACHE_TTL_SECONDS, fn () => $this->build());
        }

        // Something on fire, read live rather than through the minute's cache:
        // while the AI provider refuses the account, every author who tries
        // AI is turned away. Two cache reads.
        $payload['ai_provider'] = AiFailure::status();

        return response()->json($payload);
    }

    /**
     * @return array<string, mixed>
     */
    private function build(): array
    {
        $now = Carbon::now(self::TIMEZONE);
        $unavailable = [];

        $section = function (string $key, callable $resolve) use (&$unavailable) {
            try {
                return $resolve();
            } catch (Throwable $exception) {
                // One failing aggregate should cost the operator that widget,
                // not the whole screen. Surfaced to the client as `unavailable`
                // and reported so it still reaches the error tracker.
                report($exception);
                $unavailable[] = $key;

                return null;
            }
        };

        $payload = [
            'generated_at' => $now->toIso8601String(),
            'timezone' => self::TIMEZONE,
            'users' => $section('users', fn () => $this->users($now)),
            'workspaces' => $section('workspaces', fn () => $this->workspaces()),
            'forms' => $section('forms', fn () => $this->forms($now)),
            'submissions' => $section('submissions', fn () => $this->submissions($now)),
            'engagement' => $section('engagement', fn () => $this->engagement($now)),
            'subscriptions' => $section('subscriptions', fn () => $this->subscriptions($now)),
            'audit' => $section('audit', fn () => $this->audit($now)),
            'alerts' => $section('alerts', fn () => $this->alerts($now)),
            'discount_requests' => $section('discount_requests', fn () => $this->discountRequests()),
            'acquisition' => $section('acquisition', fn () => $this->acquisition($now)),
        ];

        return $payload + ['unavailable' => $unavailable];
    }

    /**
     * Nonprofit / student discount requests waiting for a moderator. Each is a
     * buyer who asked to pay, so the queue belongs on the attention panel.
     *
     * @return array{pending: int, oldest_pending_at: string|null}
     */
    private function discountRequests(): array
    {
        $row = \App\Models\Billing\DiscountEligibilityRequest::query()
            ->pending()
            ->selectRaw('count(*) as pending, min(created_at) as oldest')
            ->first();

        return [
            'pending' => (int) ($row->pending ?? 0),
            'oldest_pending_at' => $row?->oldest ? \Illuminate\Support\Carbon::parse($row->oldest)->toIso8601String() : null,
        ];
    }

    /**
     * The moderation queue's headline numbers.
     *
     * This is a queue a human has to work, which makes it the one block on the
     * page that describes *outstanding* effort rather than past activity — so
     * `unacknowledged` leads, and the critical slice is separated out because
     * those are the ones that should not wait for the next working day.
     *
     * Deliberately mirrors `AlertController::stats()` field-for-field: the
     * badge on the dashboard and the count on the alerts tab disagreeing would
     * make an operator distrust both.
     *
     * @return array<string, int>
     */
    private function alerts(Carbon $now): array
    {
        $row = AdminAlert::query()
            ->selectRaw(implode(', ', [
                'count(*) as total',
                'sum(case when acknowledged_at is null then 1 else 0 end) as unacknowledged',
                'sum(case when acknowledged_at is null and severity = ? then 1 else 0 end) as critical',
                'sum(case when created_at >= ? then 1 else 0 end) as last_24h',
            ]), [AdminAlert::SEVERITY_CRITICAL, $this->ago($now, 1)])
            ->first();

        return [
            'total' => (int) ($row->total ?? 0),
            'unacknowledged' => (int) ($row->unacknowledged ?? 0),
            'critical' => (int) ($row->critical ?? 0),
            'last_24h' => (int) ($row->last_24h ?? 0),
        ];
    }

    /**
     * The product's core loop, which the headline counts talk around without
     * ever stating: people *opened* a form, and some fraction of them finished
     * it. A submissions total with no denominator cannot distinguish "traffic
     * collapsed" from "the form started rejecting people", and those need
     * opposite responses.
     *
     * Whole days only, and over the trailing week — see
     * {@see AggregatesFormEngagement} for why views cannot be cut finer.
     *
     * @return array<string, mixed>
     */
    private function engagement(Carbon $now): array
    {
        // Two statements for the whole block: all four view scalars come back
        // together, then one grouped pass over the submissions. No daily series
        // here — the overview only needs the headline, and the series would
        // cost a query this page's budget does not have to spare.
        // Calendar days in the business timezone (whole days of views), never the absolute clock.
        [$fromDay, $toDay] = $this->engagementWindow($now->copy()->subDays(6)->startOfDay(), $now);
        $views = $this->formViewTotals($fromDay, $toDay);
        $outcomes = $this->submissionOutcomes($fromDay, $toDay);

        $windowViews = $views['window'];
        $starts = $outcomes['starts'];

        return [
            'views_total' => $views['total'],
            'views_7d' => $windowViews,
            'submissions_7d' => $outcomes['completed'],
            'partial_7d' => $outcomes['partial'],
            // A rate with no observed denominator is "unknown", not zero.
            'completion_rate_7d' => $windowViews > 0
                ? round($outcomes['completed'] / $windowViews, 4)
                : null,
            'abandon_rate_7d' => $starts > 0
                ? round($outcomes['partial'] / $starts, 4)
                : null,
            'window_start' => $fromDay->toDateString(),
            'window_end' => $toDay->toDateString(),
        ];
    }

    /**
     * Total base, its health split, and the sign-up windows with baselines.
     *
     * `total` counts every row in `users`, verified or not — an unverified
     * sign-up is still an acquired account — and the unverified slice is
     * returned alongside so the client can label it instead of hiding it.
     */
    private function users(Carbon $now): array
    {
        $row = User::query()
            ->selectRaw(
                implode(', ', [
                    'count(*) as total',
                    'sum(case when email_verified_at is null then 1 else 0 end) as unverified',
                    'sum(case when blocked_at is not null then 1 else 0 end) as blocked',
                    'sum(case when created_at >= ? then 1 else 0 end) as new_24h',
                    'sum(case when created_at >= ? then 1 else 0 end) as new_7d',
                    'sum(case when created_at >= ? and created_at < ? then 1 else 0 end) as previous_7d',
                    'sum(case when created_at >= ? then 1 else 0 end) as new_30d',
                    'sum(case when created_at >= ? and created_at < ? then 1 else 0 end) as previous_30d',
                ]),
                [
                    $this->ago($now, 1),
                    $this->ago($now, 7),
                    $this->ago($now, 14),
                    $this->ago($now, 7),
                    $this->ago($now, 30),
                    $this->ago($now, 60),
                    $this->ago($now, 30),
                ],
            )
            ->first();

        return [
            'total' => (int) ($row->total ?? 0),
            'verified' => (int) ($row->total ?? 0) - (int) ($row->unverified ?? 0),
            'unverified' => (int) ($row->unverified ?? 0),
            'blocked' => (int) ($row->blocked ?? 0),
            'new_24h' => (int) ($row->new_24h ?? 0),
            'new_7d' => (int) ($row->new_7d ?? 0),
            'previous_7d' => (int) ($row->previous_7d ?? 0),
            'new_30d' => (int) ($row->new_30d ?? 0),
            'previous_30d' => (int) ($row->previous_30d ?? 0),
            'timeseries' => $this->dailySignups($now),
        ];
    }

    private function workspaces(): array
    {
        return ['total' => Workspace::query()->count()];
    }

    /**
     * Forms split by soft-delete state.
     *
     * `Form` is soft-deleting, so the default builder silently hides trashed
     * rows: the old payload's `total` was really "active" while the label read
     * "total forms". Both numbers are now explicit, and `total` genuinely
     * covers every row.
     */
    private function forms(Carbon $now): array
    {
        $row = Form::withTrashed()
            ->selectRaw(
                implode(', ', [
                    'count(*) as total',
                    'sum(case when deleted_at is null then 1 else 0 end) as active',
                    'sum(case when deleted_at is not null then 1 else 0 end) as trashed',
                    'sum(case when deleted_at is null and created_at >= ? then 1 else 0 end) as new_7d',
                    'sum(case when deleted_at is null and created_at >= ? and created_at < ? then 1 else 0 end) as previous_7d',
                ]),
                [
                    $this->ago($now, 7),
                    $this->ago($now, 14),
                    $this->ago($now, 7),
                ],
            )
            ->first();

        return [
            'total' => (int) ($row->total ?? 0),
            'active' => (int) ($row->active ?? 0),
            'trashed' => (int) ($row->trashed ?? 0),
            'new_7d' => (int) ($row->new_7d ?? 0),
            'previous_7d' => (int) ($row->previous_7d ?? 0),
        ];
    }

    /**
     * Completed submissions only, matching the Trends tab's definition — a
     * partial submission is not a response, and two tabs disagreeing about
     * the same headline number is worse than either definition.
     */
    private function submissions(Carbon $now): array
    {
        $row = FormSubmission::query()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->selectRaw(
                implode(', ', [
                    'count(*) as total',
                    'sum(case when created_at >= ? then 1 else 0 end) as last_7d',
                    'sum(case when created_at >= ? and created_at < ? then 1 else 0 end) as previous_7d',
                ]),
                [
                    $this->ago($now, 7),
                    $this->ago($now, 14),
                    $this->ago($now, 7),
                ],
            )
            ->first();

        return [
            'total' => (int) ($row->total ?? 0),
            'last_7d' => (int) ($row->last_7d ?? 0),
            'previous_7d' => (int) ($row->previous_7d ?? 0),
        ];
    }

    /**
     * Billing snapshot, counted by *derived* state rather than by the raw
     * `subscriptions.status` column.
     *
     * This is the one place the overview must not invent its own definition.
     * Paddle leaves a row `active` while it is scheduled to cancel, keeps it
     * `canceled` through a grace period the customer already paid for, and
     * occasionally leaves a live status on a subscription that ended weeks
     * ago — so the raw column disagrees with the state the Subscriptions tab
     * renders and filters by. Counting it here produced numbers that could not
     * be reproduced by clicking through, and a `by_plan` list keyed on
     * Cashier's subscription *name* (`default` / `enterprise`), which is not a
     * plan at all.
     *
     * {@see SubscriptionState} owns both the badge and the filter, so its
     * predicates are reused verbatim: every count below is exactly the row set
     * `/admin/subscriptions?status=<state>` returns.
     *
     * All of it is one round-trip — a scalar subquery per state against a
     * single, from-less select.
     */
    private function subscriptions(Carbon $now): array
    {
        $at = $this->databaseTime($now);
        $states = SubscriptionState::all();

        $counts = DB::query();

        foreach ($states as $state) {
            $scope = Subscription::query();
            SubscriptionState::constrain($scope, $state, $at);
            $counts->selectSub($scope->selectRaw('count(*)'), 'state_' . $state);
        }

        $attentionScope = Subscription::query();
        SubscriptionState::constrainAttention($attentionScope, $at);
        $counts->selectSub($attentionScope->selectRaw('count(*)'), 'attention');

        // Active *and* paid: `active` alone includes open-ended staff grants,
        // which render a tier but bring in nothing. Exactly the rows behind
        // /admin/subscriptions?status=active&source=paid.
        $payingScope = Subscription::query();
        SubscriptionState::constrain($payingScope, SubscriptionState::ACTIVE, $at);
        BillingSource::constrain($payingScope, BillingSource::PAID);
        $counts->selectSub($payingScope->selectRaw('count(*)'), 'paying');
        $counts->selectSub(Subscription::query()->selectRaw('count(*)'), 'total');

        $row = $counts->first();

        $byState = [];
        foreach ($states as $state) {
            $count = (int) ($row->{'state_' . $state} ?? 0);
            if ($count > 0) {
                $byState[$state] = $count;
            }
        }
        arsort($byState);

        return [
            'total' => (int) ($row->total ?? 0),
            'active' => $byState[SubscriptionState::ACTIVE] ?? 0,
            'paying' => (int) ($row->paying ?? 0),
            'trialing' => $byState[SubscriptionState::TRIALING] ?? 0,
            'past_due' => $byState[SubscriptionState::PAST_DUE] ?? 0,
            // The Subscriptions tab's own work queue: failed payments, expired
            // trials, and trials or cancellations landing within a week.
            'attention' => (int) ($row->attention ?? 0),
            // Cast to an object so an instance with no subscriptions serialises
            // as `{}` rather than `[]`, which the client would iterate as a list.
            'by_state' => (object) $byState,
        ];
    }

    /**
     * Admin activity, with the failure slice broken out — a failed admin
     * action is the console's own smoke alarm and was previously invisible
     * from the overview.
     */
    private function audit(Carbon $now): array
    {
        $row = AdminAuditLog::query()
            ->selectRaw(
                implode(', ', [
                    'sum(case when created_at >= ? then 1 else 0 end) as last_24h',
                    'sum(case when created_at >= ? then 1 else 0 end) as last_7d',
                    'sum(case when created_at >= ? and status = ? then 1 else 0 end) as failures_24h',
                    'sum(case when created_at >= ? and status = ? then 1 else 0 end) as failures_7d',
                ]),
                [
                    $this->ago($now, 1),
                    $this->ago($now, 7),
                    $this->ago($now, 1),
                    AdminAuditLog::STATUS_FAILURE,
                    $this->ago($now, 7),
                    AdminAuditLog::STATUS_FAILURE,
                ],
            )
            ->first();

        return [
            'last_24h' => (int) ($row->last_24h ?? 0),
            'last_7d' => (int) ($row->last_7d ?? 0),
            'failures_24h' => (int) ($row->failures_24h ?? 0),
            'failures_7d' => (int) ($row->failures_7d ?? 0),
        ];
    }

    /**
     * First-touch channel mix for the trailing 30-day sign-up cohort.
     *
     * Rows with no channel are folded into `untracked` and reported next to
     * `tracked`, so the client can say "attribution is missing" instead of
     * drawing a full circle labelled "unknown" that looks like a finding.
     */
    private function acquisition(Carbon $now): array
    {
        $channel = AcquisitionChannel::sql();
        $rows = User::query()
            ->where('created_at', '>=', $this->ago($now, 30))
            ->selectRaw("{$channel} as acquisition_channel, count(*) as total")
            ->groupByRaw($channel)
            ->get();

        $byChannel = [];
        $untracked = 0;

        foreach ($rows as $row) {
            $key = trim((string) $row->acquisition_channel);
            $count = (int) $row->total;

            if ($key === '') {
                $untracked += $count;

                continue;
            }

            $byChannel[] = ['key' => $key, 'count' => $count];
        }

        usort($byChannel, fn (array $a, array $b) => [$b['count'], $a['key']] <=> [$a['count'], $b['key']]);
        $tracked = array_sum(array_column($byChannel, 'count'));

        return [
            'by_channel' => $byChannel,
            'tracked' => $tracked,
            'untracked' => $untracked,
            'total' => $tracked + $untracked,
        ];
    }

    /**
     * Zero-filled daily sign-up counts for the trailing 30 business days,
     * ending with (a partial) today. One row of conditional aggregates, so
     * the cost does not depend on how many users matched.
     *
     * @return array<int, array{date: string, count: int}>
     */
    private function dailySignups(Carbon $now): array
    {
        $series = [];
        $expressions = [];
        $bindings = [];

        // Calendar days in the business timezone: a day the clocks change on is 23 or 25 hours.
        $cursor = $now->copy()->startOfDay()->subDays(self::TREND_DAYS - 1);
        $rangeStart = $cursor->copy();

        for ($index = 0; $index < self::TREND_DAYS; $index++) {
            $next = $cursor->copy()->addDay();

            $series[] = ['date' => $cursor->toIso8601String(), 'count' => 0];
            $expressions[] = "sum(case when created_at >= ? and created_at < ? then 1 else 0 end) as bucket_{$index}";
            $bindings[] = $this->databaseTime($cursor);
            $bindings[] = $this->databaseTime($next);

            $cursor = $next;
        }

        $counts = User::query()
            ->where('created_at', '>=', $this->databaseTime($rangeStart))
            ->selectRaw(implode(', ', $expressions), $bindings)
            ->first();

        foreach ($series as $index => &$bucket) {
            $bucket['count'] = (int) ($counts->{"bucket_{$index}"} ?? 0);
        }
        unset($bucket);

        return $series;
    }

    /**
     * The start of a rolling window of `$days` × 24 hours ending now, bound for
     * the database: counted on the absolute clock, never the business
     * calendar. Seven calendar days back across a clock change are 7 days and
     * an hour (the night it goes back) or less an hour (forward), so a sign-up
     * just past the window's edge was counted in both the week and the one
     * before it (October 25, 2026).
     */
    private function ago(Carbon $now, int $days): Carbon
    {
        return $this->databaseTime($now->copy()->utc()->subDays($days));
    }

    /**
     * Business-timezone instants have to be re-expressed in the connection's
     * timezone before they are bound, or the comparison silently shifts by
     * the offset.
     */
    private function databaseTime(Carbon $value): Carbon
    {
        return $value->copy()->setTimezone((string) config('app.timezone', 'UTC'));
    }
}
