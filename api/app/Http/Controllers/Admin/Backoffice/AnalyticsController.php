<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\AggregatesFormEngagement;
use App\Http\Controllers\Controller;
use App\Http\Requests\AiUsageReportRequest;
use App\Http\Requests\CreatorActivationReportRequest;
use App\Http\Requests\CreatorReturnReportRequest;
use App\Http\Requests\SignupRefFunnelReportRequest;
use App\Models\Billing\Subscription;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\AI\AiFailure;
use App\Service\AI\Usage\AiUsageReport;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Billing\BillingSource;
use App\Service\Forms\CreatorActivationReport;
use App\Service\Forms\CreatorReturnReport;
use App\Service\Forms\SignupRefFunnelReport;
use App\Service\Revenue\ContractedRunRate;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * Aggregated trends for the backoffice analytics dashboard — the executive
 * (CEO/CTO) view the flat user list can't give. It answers, in one payload:
 * how the base grows (sign-ups over time + trend delta), what it is worth
 * (contracted MRR/ARR at list price, kept apart from the unreconciled financial
 * evidence and from access), how habitually it engages
 * (DAU/WAU/MAU + stickiness), what the product ships (submission throughput,
 * forms created, active surface), where users come from (channel / landing /
 * UTM attribution), and how it activates and retains (funnel + last-seen
 * buckets + plan mix).
 *
 * Everything is derived with indexed aggregates. Timeseries use bounded
 * conditional aggregates so the same code path works on Postgres (prod) and
 * sqlite (tests) without hydrating every matching row in PHP. The financial
 * evidence contract reads local records only — no Paddle API calls.
 * The whole payload is cached briefly so a dashboard refresh never fans out
 * into a burst of aggregate queries.
 */
class AnalyticsController extends Controller
{
    use AggregatesFormEngagement;

    private const TIMEZONE = 'Asia/Jerusalem';
    private const CACHE_TTL_SECONDS = 300;

    /** A failed AI request from before failures were sorted by kind. */
    private const AI_UNCLASSIFIED = 'unclassified';

    /** How many days the AI health card lists one by one. */
    private const AI_DAILY_DAYS = 14;
    private const TOP_LIMIT = 10;
    private const MAX_BUCKETS = 96;
    private const SUBSCRIPTION_STATUS_BASIS = 'current_active_paddle_subscription_created_before_period_end';

    /** Bound on a hand-picked window; see {@see resolveCustomRange()}. */
    private const MAX_CUSTOM_RANGE_DAYS = 731;

    /**
     * `forms:integration-events-cleanup` deletes integration events older than
     * a fortnight, so any rate computed over a longer window is measured
     * against a denominator that has been partly deleted — it would trend
     * towards "perfect" purely because the failures aged out first. Integration
     * health is therefore never reported over more than this many days, and the
     * effective window is published alongside the numbers.
     */
    private const INTEGRATION_RETENTION_DAYS = 14;

    /**
     * How many fruitless turns in a row before an owner counts as stuck.
     *
     * Mirrors `REPEAT_INTENT_MIN_ASKS` in the client's
     * `lib/forms/ai-chat-repeat-intent.js`, which is the point the product
     * offers a human instead of a fourth attempt. Keeping the two the same is
     * what makes the metric readable next to the offer; they are not the same
     * measurement, and the docblock on `stuckRuns()` says why.
     */
    private const STUCK_RUN_MIN_TURNS = 3;

    /**
     * The longest pause that still counts as the same struggle.
     *
     * Without it, three fruitless questions spread over three weeks would read
     * exactly like the incident this metric was built for, which was four in
     * nine minutes. Half an hour leaves room for an owner to go and look
     * something up between attempts without stitching together sittings that
     * had nothing to do with each other.
     */
    private const STUCK_RUN_MAX_GAP_SECONDS = 1800;

    private const RANGE_ALIASES = [
        '1d' => '24h',
        '12m' => '1y',
    ];

    /**
     * Every preset is expressed as "N calendar buckets ending with the one we
     * are currently inside". That keeps the axis honest: `30d` is exactly 30
     * daily points (not 31 with a sliced-off first day), each labelled bucket
     * really covers the whole bucket, and only the trailing bucket — the one
     * still filling up — is partial, which the payload flags explicitly.
     */
    private const RANGE_PRESETS = [
        '24h' => ['buckets' => 24, 'bucket_unit' => 'hour', 'bucket_step' => 1],
        '3d' => ['buckets' => 12, 'bucket_unit' => 'hour', 'bucket_step' => 6],
        '7d' => ['buckets' => 7, 'bucket_unit' => 'day', 'bucket_step' => 1],
        '14d' => ['buckets' => 14, 'bucket_unit' => 'day', 'bucket_step' => 1],
        '30d' => ['buckets' => 30, 'bucket_unit' => 'day', 'bucket_step' => 1],
        '90d' => ['buckets' => 90, 'bucket_unit' => 'day', 'bucket_step' => 1],
        '1y' => ['buckets' => 12, 'bucket_unit' => 'month', 'bucket_step' => 1],
    ];

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function creatorActivation(CreatorActivationReportRequest $request, CreatorActivationReport $report)
    {
        try {
            $result = $report->report(...$request->bounds());
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['from' => [$exception->getMessage()]]);
        }

        return response()->json($result)->header('Cache-Control', 'private, no-store');
    }

    /**
     * Signup → activation → signed document → paid by the CTA ref recorded
     * at signup, for one window or as a before/after comparison.
     */
    public function signupRefFunnel(SignupRefFunnelReportRequest $request, SignupRefFunnelReport $report)
    {
        try {
            $result = $request->mode() === 'compare'
                ? $report->compare(
                    $request->timestamp('split_at'),
                    (int) $request->validated('window_days'),
                    $request->asOf(),
                    $request->prefix(),
                )
                : $report->range($request->timestamp('from'), $request->timestamp('to'), $request->asOf(), $request->prefix());
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages([
                ($request->mode() === 'compare' ? 'split_at' : 'from') => [$exception->getMessage()],
            ]);
        }

        return response()->json($result)->header('Cache-Control', 'private, no-store');
    }

    public function creatorReturn(CreatorReturnReportRequest $request, CreatorReturnReport $report)
    {
        try {
            $result = $report->report(...$request->bounds());
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['from' => [$exception->getMessage()]]);
        }

        return response()->json($result)->header('Cache-Control', 'private, no-store');
    }

    /**
     * What the AI cost over a window, grouped by operation, step, model, plan,
     * day, document size or outcome. Token counts and money only - the usage
     * log holds nothing an author wrote. Same figures as
     * `formy:ai-usage-report`.
     */
    public function aiUsage(AiUsageReportRequest $request, AiUsageReport $report)
    {
        try {
            $result = $report->report(...$request->window(), groupBy: $request->groupBy(), guest: $request->guestFilter());
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['from' => [$exception->getMessage()]]);
        }

        return response()->json($result)->header('Cache-Control', 'private, no-store');
    }

    public function summary(Request $request)
    {
        $request->validate([
            'range' => 'nullable|string|max:16',
            'from' => 'nullable|date',
            'to' => 'nullable|date',
            'refresh' => ['nullable', Rule::in(['true', 'false', '1', '0'])],
        ]);

        $range = $this->normalizeRange($request->input('range'));
        $request->merge(['range' => $range]);
        $request->validate([
            'range' => ['required', Rule::in([...array_keys(self::RANGE_PRESETS), 'all', 'custom'])],
        ]);

        $custom = $range === 'custom' ? $this->resolveCustomRange($request) : null;

        // The window is part of the identity of the answer, so it has to be
        // part of the key — otherwise the first custom range an admin picks is
        // served to every subsequent one for the next five minutes.
        $cacheKey = $custom === null
            ? "admin:analytics:summary:v12:{$range}"
            : sprintf(
                'admin:analytics:summary:v12:custom:%s:%s',
                $custom['from']->toDateString(),
                $custom['to']->toDateString(),
            );

        if ($request->boolean('refresh')) {
            $payload = $this->build($range, $custom);
            Cache::put($cacheKey, $payload, self::CACHE_TTL_SECONDS);
        } else {
            $payload = Cache::remember(
                $cacheKey,
                self::CACHE_TTL_SECONDS,
                fn () => $this->build($range, $custom),
            );
        }

        // Live, not cached: an operator opening the page during an outage has
        // to see it now, not five minutes from now. Two cache reads.
        if (isset($payload['health']['ai']) && is_array($payload['health']['ai'])) {
            $payload['health']['ai']['provider'] = AiFailure::status();
        }

        return response()->json($payload);
    }

    /**
     * A hand-picked window, which is the one thing the presets cannot express:
     * "how did the campaign week actually go", "close out last month".
     *
     * Both ends are snapped to whole business days — a range picker hands over
     * dates, not instants, and an inclusive `to` is what "1–31 March" means to
     * the person who typed it. The span is capped because the bucket machinery
     * and the per-day view rollup both degrade into uselessness past a couple
     * of years, and an unbounded window is an easy way to ask the database for
     * a table scan per section.
     *
     * @return array{from: Carbon, to: Carbon}
     */
    private function resolveCustomRange(Request $request): array
    {
        $request->validate([
            'from' => 'required|date',
            'to' => 'required|date',
        ]);

        $from = Carbon::parse($request->input('from'), self::TIMEZONE)->startOfDay();
        $to = Carbon::parse($request->input('to'), self::TIMEZONE)->endOfDay();

        if ($to->lessThan($from)) {
            [$from, $to] = [$to->copy()->startOfDay(), $from->copy()->endOfDay()];
        }

        $now = Carbon::now(self::TIMEZONE);
        if ($to->greaterThan($now)) {
            $to = $now->copy();
        }

        if ($from->diffInDays($to) > self::MAX_CUSTOM_RANGE_DAYS) {
            throw ValidationException::withMessages([
                'from' => __('The selected range is longer than :days days.', [
                    'days' => self::MAX_CUSTOM_RANGE_DAYS,
                ]),
            ]);
        }

        return ['from' => $from, 'to' => $to];
    }

    /**
     * @param  array{from: Carbon, to: Carbon}|null  $custom
     */
    private function build(string $range, ?array $custom = null): array
    {
        $now = Carbon::now(self::TIMEZONE);
        // Database bindings are serialised at second precision, so an exclusive
        // `< now` bound silently drops everything that happened in the current
        // second. Observing up to the next whole second keeps every bound
        // half-open (no bucket double-counts) without losing "just now" rows.
        $observedEnd = $now->copy()->startOfSecond()->addSecond();
        $period = $this->resolvePeriod($range, $now, $custom);
        $start = $period['start'];
        $previousStart = $period['previous_start'];
        $bucketUnit = $period['bucket_unit'];
        $bucketStep = $period['bucket_step'];

        // A closed historical window stops at its own end, not at "now" —
        // otherwise every custom range silently runs to the present and the
        // comparison is measured against a window that never ended.
        if ($custom !== null) {
            $observedEnd = $custom['to']->copy()->startOfSecond()->addSecond();
        }

        $windows = $this->bucketWindows($start, $observedEnd, $bucketUnit, $bucketStep, $period['buckets']);
        $previousWindows = $previousStart === null
            ? []
            : $this->bucketWindows($previousStart, $start, $bucketUnit, $bucketStep, count($windows));

        $signups = $this->signups($previousStart, $windows, $previousWindows, $bucketUnit, $bucketStep);
        $product = $this->product($start, $previousStart, $observedEnd, $windows, $previousWindows, $bucketUnit, $bucketStep);
        $partialWindow = $this->partialWindow($windows);
        $activity = $this->userActivitySnapshot($now);

        return [
            'generated_at' => $now->toIso8601String(),
            'range' => $range,
            'period' => [
                'start_at' => $start->toIso8601String(),
                'end_at' => ($custom === null ? $now : $custom['to'])->toIso8601String(),
                'comparison_start_at' => $previousStart?->toIso8601String(),
                'comparison_end_at' => $previousStart === null ? null : $start->toIso8601String(),
                'comparison_available' => $previousStart !== null,
                'granularity' => $period['granularity'],
                'bucket_count' => count($signups['timeseries']),
                // The trailing bucket is still filling up. Flagging it lets the
                // dashboard mark the dip instead of reading it as a collapse.
                'complete_bucket_count' => count($windows) - ($partialWindow === null ? 0 : 1),
                'partial_bucket_at' => $partialWindow === null ? null : $partialWindow['start']->toIso8601String(),
                'timezone' => self::TIMEZONE,
                'custom' => $custom !== null,
            ],
            'coverage' => $this->coverage($activity),
            'signups' => $signups,
            'revenue' => $this->revenue($start, $observedEnd),
            'engagement' => $this->engagement($activity),
            'product' => $product,
            'conversion' => $this->conversion($start, $previousStart, $observedEnd),
            'top' => $this->top($start, $observedEnd),
            'health' => $this->health($start, $observedEnd, $now),
            'acquisition' => $this->acquisition($start, $observedEnd),
            'funnel' => $this->funnel($start, $previousStart, $observedEnd),
            'email_verification' => $this->emailVerification($start, $observedEnd),
            'plans' => $this->plans($start, $observedEnd),
            'retention' => $this->retention($activity),
            'cohorts' => $this->cohorts($now),
        ];
    }

    private function normalizeRange(?string $range): string
    {
        $normalized = strtolower(trim($range ?? ''));
        if ($normalized === '') {
            return '30d';
        }

        return self::RANGE_ALIASES[$normalized] ?? $normalized;
    }

    /**
     * @return array{
     *   start: Carbon,
     *   previous_start: Carbon|null,
     *   buckets: int|null,
     *   bucket_unit: string,
     *   bucket_step: int,
     *   granularity: string
     * }
     */
    /**
     * @param  array{from: Carbon, to: Carbon}|null  $custom
     */
    private function resolvePeriod(string $range, Carbon $now, ?array $custom = null): array
    {
        if ($range === 'custom' && $custom !== null) {
            $end = $custom['to'];
            [$bucketUnit, $bucketStep, $granularity] = $this->adaptiveGranularity($custom['from'], $end);
            $start = $this->alignBucketStart($custom['from'], $bucketUnit, $bucketStep);
            $buckets = $this->bucketCount($start, $end, $bucketUnit, $bucketStep);

            return [
                'start' => $start,
                // A like-for-like window immediately before the chosen one, so
                // "was this campaign week better than the one before it" is
                // answerable without picking a second range by hand.
                'previous_start' => $this->rewindBuckets($start, $bucketUnit, $bucketStep, max($buckets, 1)),
                'buckets' => $buckets,
                'bucket_unit' => $bucketUnit,
                'bucket_step' => $bucketStep,
                'granularity' => $granularity,
            ];
        }

        if ($range === 'all') {
            $earliest = $this->allTimeStart($now);
            [$bucketUnit, $bucketStep, $granularity] = $this->adaptiveGranularity($earliest, $now);

            return [
                'start' => $this->alignBucketStart($earliest, $bucketUnit, $bucketStep),
                'previous_start' => null,
                'buckets' => null,
                'bucket_unit' => $bucketUnit,
                'bucket_step' => $bucketStep,
                'granularity' => $granularity,
            ];
        }

        $preset = self::RANGE_PRESETS[$range];
        $bucketUnit = $preset['bucket_unit'];
        $bucketStep = $preset['bucket_step'];
        $buckets = $preset['buckets'];

        // Anchor on the bucket `now` falls inside, then walk back N-1 whole
        // buckets. Both ends land on calendar boundaries, so the first point is
        // never a sliced-off fragment and the series has exactly N points.
        $current = $this->alignBucketStart($now, $bucketUnit, $bucketStep);
        $start = $this->rewindBuckets($current, $bucketUnit, $bucketStep, $buckets - 1);

        return [
            'start' => $start,
            'previous_start' => $this->rewindBuckets($start, $bucketUnit, $bucketStep, $buckets),
            'buckets' => $buckets,
            'bucket_unit' => $bucketUnit,
            'bucket_step' => $bucketStep,
            'granularity' => $this->granularityLabel($bucketUnit, $bucketStep),
        ];
    }

    private function allTimeStart(Carbon $now): Carbon
    {
        $earliest = collect([
            User::query()->min('created_at'),
            Form::query()->min('created_at'),
            FormSubmission::query()->min('created_at'),
            Subscription::query()->min('created_at'),
        ])->filter()
            ->map(fn ($timestamp) => Carbon::parse($timestamp)->setTimezone(self::TIMEZONE))
            ->sortBy(fn (Carbon $timestamp) => $timestamp->getTimestamp())
            ->first();

        return $earliest instanceof Carbon ? $earliest : $now->copy()->subDay();
    }

    /**
     * Keep all-time charts under the server-side bucket cap while preserving
     * useful detail for newer installations.
     *
     * @return array{string, int, string}
     */
    private function adaptiveGranularity(Carbon $start, Carbon $now): array
    {
        $candidates = [
            ['hour', 1, 'hour'],
            ['day', 1, 'day'],
            ['month', 1, 'month'],
            ['month', 3, 'quarter'],
            ['year', 1, 'year'],
        ];

        foreach ($candidates as [$unit, $step, $label]) {
            if ($this->bucketCount($start, $now, $unit, $step) <= self::MAX_BUCKETS) {
                return [$unit, $step, $label];
            }
        }

        $yearStep = 2;
        while ($this->bucketCount($start, $now, 'year', $yearStep) > self::MAX_BUCKETS) {
            $yearStep++;
        }

        return ['year', $yearStep, 'year'];
    }

    private function granularityLabel(string $unit, int $step): string
    {
        if ($step === 1) {
            return $unit;
        }

        if ($unit === 'month' && $step === 3) {
            return 'quarter';
        }

        return "{$step}_{$unit}s";
    }

    /**
     * Sign-up counts bucketed in local time, zero-filled, plus the
     * running total and the prior equal-length window for a trend delta and a
     * point-for-point overlay.
     */
    private function signups(
        ?Carbon $previousStart,
        array $windows,
        array $previousWindows,
        string $bucketUnit,
        int $bucketStep,
    ): array {
        $series = $this->countByBuckets(User::query(), $windows);
        $previousSeries = $this->countByBuckets(User::query(), $previousWindows);

        return [
            'granularity' => $this->granularityLabel($bucketUnit, $bucketStep),
            'timeseries' => $series,
            'previous_timeseries' => $previousStart === null ? null : $previousSeries,
            'total_in_range' => array_sum(array_column($series, 'count')),
            'previous_total' => $previousStart === null
                ? null
                : array_sum(array_column($previousSeries, 'count')),
        ];
    }

    /**
     * Calendar bucket windows covering `[start, end)`. Each window carries its
     * real observation boundaries, so the trailing window — the bucket `now`
     * sits inside — is clipped to `end` and flagged as partial instead of
     * silently under-reporting a full bucket.
     *
     * `$count` pins the number of buckets for the fixed presets, which is what
     * makes "last 30 days" exactly 30 points including the one in progress.
     *
     * @return array<int, array{start: Carbon, end: Carbon, partial: bool}>
     */
    private function bucketWindows(
        Carbon $start,
        Carbon $end,
        string $bucketUnit,
        int $bucketStep,
        ?int $count = null,
    ): array {
        $windows = [];
        $cursor = $this->alignBucketStart($start, $bucketUnit, $bucketStep);
        $limit = min($count ?? self::MAX_BUCKETS, self::MAX_BUCKETS);

        while (count($windows) < $limit) {
            if ($count === null && $cursor->gte($end)) {
                break;
            }

            $next = $this->advanceBucket($cursor, $bucketUnit, $bucketStep);
            $windowEnd = $next->gt($end) ? $end->copy() : $next->copy();

            $windows[] = [
                'start' => $cursor->copy(),
                'end' => $windowEnd->lt($cursor) ? $cursor->copy() : $windowEnd,
                'partial' => $next->gt($end),
            ];
            $cursor = $next;
        }

        // Fold any remainder into the final bucket rather than dropping records
        // out of the totals: the bucket cap can bite on a long "all" range.
        if ($windows !== [] && $cursor->lt($end)) {
            $last = array_key_last($windows);
            $windows[$last]['end'] = $end->copy();
            $windows[$last]['partial'] = true;
        }

        return $windows;
    }

    /**
     * @param  array<int, array{start: Carbon, end: Carbon, partial: bool}>  $windows
     * @return array{start: Carbon, end: Carbon, partial: bool}|null
     */
    private function partialWindow(array $windows): ?array
    {
        if ($windows === []) {
            return null;
        }

        $last = $windows[array_key_last($windows)];

        return $last['partial'] ? $last : null;
    }

    /**
     * Zero-filled timeseries with bounded conditional aggregates: a quiet day
     * comes back as an explicit `0` rather than a missing point, so the axis
     * cannot silently compress time. The database returns a single row
     * regardless of how many records match.
     *
     * @param  array<int, array{start: Carbon, end: Carbon, partial: bool}>  $windows
     * @return array<int, array{date: string, count: int, partial?: bool}>
     */
    private function countByBuckets($query, array $windows): array
    {
        if ($windows === []) {
            return [];
        }

        $expressions = [];
        $bindings = [];
        foreach ($windows as $index => $window) {
            $expressions[] = "SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS bucket_{$index}";
            $bindings[] = $this->databaseTime($window['start']);
            $bindings[] = $this->databaseTime($window['end']);
        }

        $counts = (clone $query)
            ->where('created_at', '>=', $this->databaseTime($windows[0]['start']))
            ->where('created_at', '<', $this->databaseTime($windows[array_key_last($windows)]['end']))
            ->selectRaw(implode(', ', $expressions), $bindings)
            ->first();

        $series = [];
        foreach ($windows as $index => $window) {
            $point = [
                'date' => $window['start']->toIso8601String(),
                'count' => (int) ($counts->{"bucket_{$index}"} ?? 0),
            ];
            if ($window['partial']) {
                $point['partial'] = true;
            }
            $series[] = $point;
        }

        return $series;
    }

    private function bucketCount(
        Carbon $start,
        Carbon $end,
        string $unit,
        int $step,
    ): int {
        $count = 0;
        $cursor = $this->alignBucketStart($start, $unit, $step);

        while ($cursor->lt($end) && $count <= self::MAX_BUCKETS) {
            $cursor = $this->advanceBucket($cursor, $unit, $step);
            $count++;
        }

        return $count;
    }

    private function alignBucketStart(Carbon $start, string $unit, int $step): Carbon
    {
        return match ($unit) {
            'hour' => $start->copy()
                ->startOfHour()
                ->hour((int) floor($start->hour / max(1, $step)) * max(1, $step)),
            'day' => $start->copy()->startOfDay(),
            'month' => $step === 3
                ? $start->copy()
                    ->month(((int) floor(($start->month - 1) / 3) * 3) + 1)
                    ->startOfMonth()
                : $start->copy()->startOfMonth(),
            'year' => $start->copy()->startOfYear(),
            default => $start->copy(),
        };
    }

    private function advanceBucket(Carbon $cursor, string $unit, int $step): Carbon
    {
        return match ($unit) {
            'hour' => $cursor->copy()->addHours($step),
            'month' => $cursor->copy()->addMonthsNoOverflow($step),
            'year' => $cursor->copy()->addYears($step),
            default => $cursor->copy()->addDays($step),
        };
    }

    private function rewindBuckets(Carbon $cursor, string $unit, int $step, int $buckets): Carbon
    {
        $amount = $step * max(0, $buckets);

        return match ($unit) {
            'hour' => $cursor->copy()->subHours($amount),
            'month' => $cursor->copy()->subMonthsNoOverflow($amount),
            'year' => $cursor->copy()->subYears($amount),
            default => $cursor->copy()->subDays($amount),
        };
    }

    private function databaseTime(Carbon $value): Carbon
    {
        return $value->copy()->setTimezone((string) config('app.timezone', 'UTC'));
    }

    /**
     * The start of a rolling window of `$days` × 24 hours ending now, bound for
     * the database: counted on the absolute clock, never the business calendar
     * (seven calendar days back across a clock change are 7 days and an hour,
     * or an hour less). The range's calendar buckets keep the business
     * timezone; DAU/WAU/MAU, the retention buckets and a cohort's 30 active
     * days are rolling, as {@see OverviewController} counts its windows.
     */
    private function ago(Carbon $now, int $days): Carbon
    {
        return $this->databaseTime($now->copy()->utc()->subDays($days));
    }

    private function revenue(Carbon $start, Carbon $end): array
    {
        // Bucket ends may be rounded to the next second; evidence never
        // claims follow-up beyond the time it is actually collected.
        $observedEnd = $end->min(Carbon::now());
        $report = app(RevenueMetricsReport::class)->report($start, $observedEnd);
        $newInRange = $this->countInRange($this->eligibleSubscriptions(), $start, $end);
        $endedInRange = $this->eligibleSubscriptions()
            ->whereNotNull('ends_at')
            ->where('ends_at', '>=', $this->databaseTime($start))
            ->where('ends_at', '<', $this->databaseTime($end))
            ->count();

        return [
            ...$report,
            'contracted_run_rate' => app(ContractedRunRate::class)->report($observedEnd),
            'lifecycle_basis' => 'eligible_subscription_rows_created_or_ending_in_window_not_revenue',
            'new_in_range' => $newInRange,
            'churned_in_range' => $endedInRange,
            'net_in_range' => $newInRange - $endedInRange,
        ];
    }

    private function eligibleSubscriptions(): Builder
    {
        return Subscription::query()->whereHasMorph(
            'billable',
            [User::class],
            app(RevenueMetricsReport::class)->constrainEligibleUsers(...),
        );
    }

    /**
     * Product-usage engagement counts keyed off the last-seen signal:
     * daily / weekly / monthly active users plus the DAU÷MAU "stickiness"
     * ratio — the canonical measure of how habitual the base is.
     *
     * @param  array<string, int>  $activity
     */
    private function engagement(array $activity): array
    {
        $dau = $activity['seen_1d'];
        $mau = $activity['seen_30d'];

        return [
            'dau' => $dau,
            'wau' => $activity['seen_7d'],
            'mau' => $mau,
            'stickiness' => $mau > 0 ? round($dau / $mau, 4) : 0.0,
        ];
    }

    /**
     * Every whole-base count this payload needs, in one pass over `users`.
     * Retention buckets, DAU/WAU/MAU and the coverage ratios all read the same
     * two columns, so eleven separate table scans collapse into a single set of
     * conditional aggregates — and the numbers can no longer disagree with each
     * other because they are now guaranteed to come from one snapshot.
     *
     * @return array<string, int>
     */
    private function userActivitySnapshot(Carbon $now): array
    {
        $seenSince = fn (string $alias, int $days) => "SUM(CASE WHEN last_seen_at IS NOT NULL AND last_seen_at >= ? THEN 1 ELSE 0 END) AS {$alias}";

        $row = User::query()
            ->selectRaw(
                implode(', ', [
                    'COUNT(*) AS users_total',
                    $seenSince('seen_1d', 1),
                    $seenSince('seen_7d', 7),
                    $seenSince('seen_30d', 30),
                    $seenSince('seen_90d', 90),
                    'SUM(CASE WHEN last_seen_at IS NOT NULL THEN 1 ELSE 0 END) AS seen_ever',
                    "SUM(CASE WHEN acquisition_channel IS NOT NULL AND acquisition_channel <> '' THEN 1 ELSE 0 END) AS acquisition_tracked",
                ]),
                [
                    $this->ago($now, 1),
                    $this->ago($now, 7),
                    $this->ago($now, 30),
                    $this->ago($now, 90),
                ],
            )
            ->first();

        return [
            'users_total' => (int) ($row->users_total ?? 0),
            'seen_1d' => (int) ($row->seen_1d ?? 0),
            'seen_7d' => (int) ($row->seen_7d ?? 0),
            'seen_30d' => (int) ($row->seen_30d ?? 0),
            'seen_90d' => (int) ($row->seen_90d ?? 0),
            'seen_ever' => (int) ($row->seen_ever ?? 0),
            'acquisition_tracked' => (int) ($row->acquisition_tracked ?? 0),
        ];
    }

    /**
     * Product-health throughput (the CTO view): completed-submission volume
     * over time with a trend delta, forms created in range, and how many
     * distinct forms actually received a response — a live "active surface"
     * signal that headline totals hide.
     */
    private function product(
        Carbon $start,
        ?Carbon $previousStart,
        Carbon $now,
        array $windows,
        array $previousWindows,
        string $bucketUnit,
        int $bucketStep,
    ): array {
        $completed = fn () => FormSubmission::query()
            ->where('status', FormSubmission::STATUS_COMPLETED);

        $submissionSeries = $this->countByBuckets($completed(), $windows);
        $previousSubmissionSeries = $this->countByBuckets($completed(), $previousWindows);

        // Forms created in range that their author has made their own. The
        // drafts the editor kept by itself, untouched since, are reported
        // beside them rather than inside them.
        $formsCreated = $this->countInRange(Form::query()->authored(), $start, $now);
        $formsCreatedPrevious = $previousStart === null
            ? null
            : $this->countInRange(Form::query()->authored(), $previousStart, $start);
        $untouchedAutoKept = $this->countInRange(Form::query()->untouchedAutoKept(), $start, $now);

        $activeForms = $completed()
            ->where('created_at', '>=', $this->databaseTime($start))
            ->where('created_at', '<', $this->databaseTime($now))
            ->distinct()
            ->count('form_id');

        return [
            'granularity' => $this->granularityLabel($bucketUnit, $bucketStep),
            'submissions' => [
                'timeseries' => $submissionSeries,
                'previous_timeseries' => $previousStart === null ? null : $previousSubmissionSeries,
                'total_in_range' => array_sum(array_column($submissionSeries, 'count')),
                'previous_total' => $previousStart === null
                    ? null
                    : array_sum(array_column($previousSubmissionSeries, 'count')),
            ],
            'forms_created' => [
                'total_in_range' => $formsCreated,
                'previous_total' => $formsCreatedPrevious,
                'untouched_auto_drafts_in_range' => $untouchedAutoKept,
            ],
            'active_forms' => $activeForms,
        ];
    }

    /**
     * Half-open `[start, end)` count. Every range in this payload uses the same
     * convention so a record on a boundary is never counted in two adjacent
     * windows (which would inflate both a bucket and its comparison baseline).
     */
    private function countInRange($query, Carbon $start, Carbon $end): int
    {
        return (clone $query)
            ->where('created_at', '>=', $this->databaseTime($start))
            ->where('created_at', '<', $this->databaseTime($end))
            ->count();
    }

    /**
     * First-touch acquisition breakdowns for the sign-up cohort in range.
     */
    private function acquisition(Carbon $start, Carbon $end): array
    {
        $cohort = fn () => User::query()
            ->where('created_at', '>=', $this->databaseTime($start))
            ->where('created_at', '<', $this->databaseTime($end));
        $counts = $cohort()
            ->selectRaw(
                'COUNT(*) AS cohort_total, '
                ."SUM(CASE WHEN acquisition_channel IS NOT NULL AND acquisition_channel <> '' THEN 1 ELSE 0 END) AS tracked, "
                ."SUM(CASE WHEN hear_about_us IS NOT NULL AND hear_about_us <> '' THEN 1 ELSE 0 END) AS self_reported",
            )
            ->first();
        $total = (int) ($counts->cohort_total ?? 0);
        $tracked = (int) ($counts->tracked ?? 0);
        $selfReported = (int) ($counts->self_reported ?? 0);
        $byChannel = $this->channelCounts($cohort());
        $selfReportedSources = $this->selfReportedSources($cohort());

        return [
            'by_channel' => $byChannel,
            'top_sources' => $this->groupCount($cohort(), 'first_utm_source', self::TOP_LIMIT),
            'top_mediums' => $this->groupCount($cohort(), 'first_utm_medium', self::TOP_LIMIT),
            'top_campaigns' => $this->groupCount($cohort(), 'first_utm_campaign', self::TOP_LIMIT),
            'top_landing_pages' => $this->groupCount($cohort(), 'first_landing_page', self::TOP_LIMIT),
            // What people *said* when asked, next to what the browser reported.
            // The two answer different questions and routinely disagree: an ad
            // blocker, a stripped referrer or a link pasted into a chat app all
            // erase the machine signal while leaving the self-reported one
            // intact, and "a friend told me" has no machine equivalent at all.
            'self_reported' => $selfReportedSources,
            'self_reported_coverage' => [
                'answered' => $selfReported,
                'total' => $total,
                'rate' => $total > 0 ? round($selfReported / $total, 4) : null,
            ],
            'ai_share' => $this->aiShare($total, $byChannel, $selfReportedSources, $selfReported),
            'untracked' => $total - $tracked,
            'coverage' => [
                'tracked' => $tracked,
                'total' => $total,
                'rate' => $total > 0 ? round($tracked / $total, 4) : null,
            ],
        ];
    }

    /**
     * Signups per reported channel ({@see AcquisitionChannel}), biggest first.
     * Untracked rows are left out exactly as before; they are `untracked`.
     *
     * @return array<int, array{key: string, count: int}>
     */
    private function channelCounts($query): array
    {
        $channel = AcquisitionChannel::sql();
        $rows = $query->whereNotNull('acquisition_channel')
            ->where('acquisition_channel', '!=', '')
            ->selectRaw("{$channel} as key, count(*) as total")
            ->groupByRaw($channel)
            ->get()
            ->map(fn ($row) => ['key' => (string) $row->key, 'count' => (int) $row->total])
            ->all();
        $order = array_flip(AcquisitionChannel::ALL);
        usort($rows, fn (array $a, array $b) => [$b['count'], $order[$a['key']] ?? PHP_INT_MAX, $a['key']]
            <=> [$a['count'], $order[$b['key']] ?? PHP_INT_MAX, $b['key']]);

        return $rows;
    }

    /**
     * How many signups in the cohort an AI assistant brought, measured twice.
     *
     * First touch counts the reported `ai_assistant` channel; self-reported
     * counts the "AI chat" answer to "how did you hear about us". Both are lower
     * bounds of the same thing and miss different people: an assistant that
     * strips the referrer leaves no first touch, and most people never answer
     * the question. Both are shares of the whole cohort, and the larger one is
     * the number to plan with. Neither feeds the other.
     */
    private function aiShare(int $total, array $byChannel, array $selfReportedSources, int $answered): array
    {
        $countOf = fn (array $rows) => (int) (collect($rows)->firstWhere('key', AcquisitionChannel::AI_ASSISTANT)['count'] ?? 0);
        $rate = fn (int $count) => $total > 0 ? round($count / $total, 4) : null;
        $firstTouch = $countOf($byChannel);
        // The self-report allowlist uses the same token as the channel.
        $said = $countOf($selfReportedSources);
        $basis = $said > $firstTouch ? 'self_reported' : 'first_touch';
        $planning = max($firstTouch, $said);

        return [
            'first_touch' => ['count' => $firstTouch, 'total' => $total, 'rate' => $rate($firstTouch)],
            'self_reported' => ['count' => $said, 'answered' => $answered, 'total' => $total, 'rate' => $rate($said)],
            'planning' => ['basis' => $basis, 'count' => $planning, 'total' => $total, 'rate' => $rate($planning)],
        ];
    }

    /**
     * Self-reported sign-up sources, biggest first.
     *
     * Free-text answers are stored as the composite `other: <note>`, so every
     * one of them is a distinct value and grouping raw would shatter the Other
     * bucket into a long tail of ones. They are folded back into a single
     * `other` key here; the notes themselves are read on the user record, not
     * in an aggregate.
     */
    private function selfReportedSources($query): array
    {
        $rows = $this->groupCount($query, 'hear_about_us');
        $totals = [];

        foreach ($rows as $row) {
            $key = str_starts_with($row['key'], 'other:') ? 'other' : $row['key'];
            $totals[$key] = ($totals[$key] ?? 0) + $row['count'];
        }

        arsort($totals);

        return array_map(
            fn ($key, $count) => ['key' => $key, 'count' => $count],
            array_keys($totals),
            array_values($totals),
        );
    }

    /**
     * Grouped counts for a column, non-null only, biggest first.
     *
     * @return array<int, array{key: string, count: int}>
     */
    private function groupCount($query, string $column, ?int $limit = null): array
    {
        $query->whereNotNull($column)
            ->where($column, '!=', '')
            ->selectRaw("{$column} as key, count(*) as total")
            ->groupBy($column)
            ->orderByDesc('total');

        if ($limit !== null) {
            $query->limit($limit);
        }

        return $query->get()
            ->map(fn ($row) => ['key' => (string) $row->key, 'count' => (int) $row->total])
            ->all();
    }

    /**
     * Activation funnel for the sign-up cohort in range.
     *
     * The headline stages are cumulative: each one is a strict subset of the
     * stage above it, so "% from the previous stage" is a real conversion rate
     * and can never exceed 100%. Raw counts are kept alongside in `totals`.
     * The last stage is a current active Paddle subscription (trials and
     * staff grants excluded), not payment or reconstructed historical access.
     */
    private function funnel(Carbon $start, ?Carbon $previousStart, Carbon $end): array
    {
        $current = $this->funnelCounts($start, $end);
        $previous = $previousStart === null
            ? null
            : $this->funnelCounts($previousStart, $start);

        return [
            ...$current,
            'previous' => $previous,
        ];
    }

    private function funnelCounts(Carbon $start, Carbon $end): array
    {
        $databaseStart = $this->databaseTime($start);
        $databaseEnd = $this->databaseTime($end);
        $cohort = fn () => app(RevenueMetricsReport::class)->eligibleUsers()
            ->where('created_at', '>=', $databaseStart)
            ->where('created_at', '<', $databaseEnd);

        $verified = fn ($query) => $query
            ->whereNotNull('email_verified_at')
            ->where('users.email_verified_at', '<', $databaseEnd);
        // Built means authored by the end of the range: a draft the editor
        // kept by itself when a template was opened counts from its first
        // real edit or publish, and not at all while untouched.
        $builtForm = fn ($query) => $query
            ->whereHas('forms', fn ($form) => $form->authored()
                ->whereRaw(Form::authoredTimeSql() . ' < ?', [$databaseEnd]));
        $gotResponse = fn ($query) => $query
            ->whereHas('submissions', fn ($sub) => $sub
                ->where('status', FormSubmission::STATUS_COMPLETED)
                ->where('form_submissions.created_at', '<', $databaseEnd));
        // Active Paddle subscriptions only: a trial of either kind or a staff
        // grant is not a converted customer.
        $subscriptionStatus = fn ($query) => $query
            ->whereHas('subscriptions', fn ($sub) => BillingSource::constrainPaying($sub)
                ->where('subscriptions.created_at', '<', $databaseEnd));

        $signedUp = $cohort()->count();
        $verifiedCount = $verified($cohort())->count();
        $builtFormCount = $builtForm($verified($cohort()))->count();
        $gotResponseCount = $gotResponse($builtForm($verified($cohort())))->count();
        $subscriptionCount = $subscriptionStatus($gotResponse($builtForm($verified($cohort()))))->count();

        return [
            'signed_up' => $signedUp,
            'verified' => $verifiedCount,
            'built_form' => $builtFormCount,
            'got_response' => $gotResponseCount,
            'subscription_status' => $subscriptionCount,
            'exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'subscription_status_basis' => self::SUBSCRIPTION_STATUS_BASIS,
            'totals' => [
                'signed_up' => $signedUp,
                'verified' => $verifiedCount,
                'built_form' => $builtForm($cohort())->count(),
                'got_response' => $gotResponse($cohort())->count(),
                'subscription_status' => $subscriptionStatus($cohort())->count(),
            ],
        ];
    }

    /**
     * Verification latency + delivery quality for the sign-up cohort in range.
     *
     * The latency buckets are conditional aggregates rather than a row scan:
     * an "all time" range would otherwise stream every user who ever signed up
     * through PHP just to subtract two timestamps.
     */
    private function emailVerification(Carbon $start, Carbon $end): array
    {
        $databaseStart = $this->databaseTime($start);
        $databaseEnd = $this->databaseTime($end);
        $cohort = fn () => User::query()
            ->where('users.created_at', '>=', $databaseStart)
            ->where('users.created_at', '<', $databaseEnd);

        $verifiedWithin = fn (int $seconds) => 'SUM(CASE WHEN users.email_verified_at IS NOT NULL'
            .' AND users.email_verified_at >= users.created_at'
            ." AND users.email_verified_at <= {$this->timestampOffsetSql('users.created_at', $seconds)}"
            .' THEN 1 ELSE 0 END)';

        $latency = $cohort()
            ->selectRaw(
                'COUNT(*) AS signed_up, '
                .$verifiedWithin(10 * 60).' AS within_10m, '
                .$verifiedWithin(60 * 60).' AS within_1h, '
                .$verifiedWithin(24 * 60 * 60).' AS within_24h',
            )
            ->first();

        $signedUp = (int) ($latency->signed_up ?? 0);

        $resends = EmailVerificationEvent::query()
            ->join('users', 'users.id', '=', 'email_verification_events.user_id')
            ->where('users.created_at', '>=', $databaseStart)
            ->where('users.created_at', '<', $databaseEnd)
            ->where('email_verification_events.event_type', EmailVerificationEvent::REQUESTED)
            ->where('email_verification_events.send_count', '>', 1)
            ->selectRaw(
                'email_verification_events.user_id, users.email_verified_at, '
                .'min(email_verification_events.occurred_at) as first_resend_at, '
                .'count(*) as resend_requests',
            )
            ->groupBy('email_verification_events.user_id', 'users.email_verified_at')
            ->get();
        $resendVerified = $resends->filter(function ($resend): bool {
            return $resend->email_verified_at !== null
                && Carbon::parse($resend->email_verified_at)
                    ->greaterThanOrEqualTo(Carbon::parse($resend->first_resend_at));
        })->count();

        $providerCounts = EmailVerificationEvent::query()
            ->join('users', 'users.id', '=', 'email_verification_events.user_id')
            ->where('users.created_at', '>=', $databaseStart)
            ->where('users.created_at', '<', $databaseEnd)
            ->whereIn('email_verification_events.event_type', [
                EmailVerificationEvent::DELIVERED,
                EmailVerificationEvent::BOUNCED,
                EmailVerificationEvent::COMPLAINED,
                EmailVerificationEvent::DELIVERY_DELAYED,
            ])
            ->selectRaw('email_verification_events.event_type, count(*) as total')
            ->groupBy('email_verification_events.event_type')
            ->pluck('total', 'email_verification_events.event_type');

        $metric = fn (int $count) => [
            'count' => $count,
            'rate' => $signedUp > 0 ? round(($count / $signedUp) * 100, 1) : 0.0,
        ];

        return [
            'within_10m' => $metric((int) ($latency->within_10m ?? 0)),
            'within_1h' => $metric((int) ($latency->within_1h ?? 0)),
            'within_24h' => $metric((int) ($latency->within_24h ?? 0)),
            'resend_requests' => (int) $resends->sum('resend_requests'),
            'resend_users' => $resends->count(),
            'resend_verified' => $resendVerified,
            'resend_conversion_rate' => $resends->isNotEmpty()
                ? round(($resendVerified / $resends->count()) * 100, 1)
                : 0.0,
            'provider' => [
                'delivered' => (int) $providerCounts->get(EmailVerificationEvent::DELIVERED, 0),
                'bounced' => (int) $providerCounts->get(EmailVerificationEvent::BOUNCED, 0),
                'complained' => (int) $providerCounts->get(EmailVerificationEvent::COMPLAINED, 0),
                'delayed' => (int) $providerCounts->get(EmailVerificationEvent::DELIVERY_DELAYED, 0),
            ],
        ];
    }

    /**
     * Portable "column + N seconds" SQL. `$seconds` is always an internal
     * constant, never request input.
     */
    private function timestampOffsetSql(string $column, int $seconds): string
    {
        return match (DB::connection()->getDriverName()) {
            'sqlite' => "datetime({$column}, '+{$seconds} seconds')",
            'mysql', 'mariadb' => "date_add({$column}, interval {$seconds} second)",
            default => "{$column} + interval '{$seconds} seconds'",
        };
    }

    /**
     * Live subscriptions by billing source, so trials and staff grants are
     * their own buckets, and the share of eligible signups with an active
     * Paddle subscription. A subscription status does not prove payment.
     */
    private function plans(Carbon $start, Carbon $end): array
    {
        $source = BillingSource::caseSql();
        $distribution = $this->eligibleSubscriptions()
            ->whereIn('status', ['active', 'trialing'])
            ->selectRaw("{$source} as key, count(*) as total")
            ->groupBy('key')
            ->orderByDesc('total')
            ->orderBy('key')
            ->get()
            ->map(fn ($row) => ['key' => (string) $row->key, 'count' => (int) $row->total])
            ->all();

        $cohort = fn () => app(RevenueMetricsReport::class)->eligibleUsers()
            ->where('created_at', '>=', $this->databaseTime($start))
            ->where('created_at', '<', $this->databaseTime($end));
        $signedUp = $cohort()->count();
        $withSubscription = $cohort()
            ->whereHas('subscriptions', fn ($sub) => BillingSource::constrainPaying($sub)
                ->where('subscriptions.created_at', '<', $this->databaseTime($end)))
            ->count();

        return [
            'distribution' => $distribution,
            // An empty cohort has no conversion rate. Reporting 0% would be a
            // claim about a period in which nobody signed up.
            'subscription_status_rate' => $signedUp > 0 ? round($withSubscription / $signedUp, 4) : null,
            'signed_up' => $signedUp,
            'subscription_status' => $withSubscription,
            'exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'basis' => self::SUBSCRIPTION_STATUS_BASIS,
            'distribution_basis' => 'live_subscriptions_by_billing_source',
        ];
    }

    /**
     * Whole-base retention buckets keyed off the last-seen activity signal.
     * Buckets are derived from cumulative counts so they are disjoint by
     * construction and always sum to the whole user base.
     *
     * @param  array<string, int>  $activity
     */
    private function retention(array $activity): array
    {
        $buckets = [
            'seen_7d' => $activity['seen_7d'],
            'seen_30d' => $activity['seen_30d'] - $activity['seen_7d'],
            'seen_90d' => $activity['seen_90d'] - $activity['seen_30d'],
            'older' => $activity['seen_ever'] - $activity['seen_90d'],
            'never' => $activity['users_total'] - $activity['seen_ever'],
        ];

        return [
            ...$buckets,
            'total' => $activity['users_total'],
            'observed' => $activity['seen_ever'],
        ];
    }

    /**
     * @param  array<string, int>  $activity
     */
    private function coverage(array $activity): array
    {
        $usersTotal = $activity['users_total'];

        return [
            'users_total' => $usersTotal,
            'acquisition' => [
                'tracked' => $activity['acquisition_tracked'],
                'rate' => $usersTotal > 0 ? round($activity['acquisition_tracked'] / $usersTotal, 4) : null,
            ],
            'activity' => [
                'tracked' => $activity['seen_ever'],
                'rate' => $usersTotal > 0 ? round($activity['seen_ever'] / $usersTotal, 4) : null,
            ],
        ];
    }

    /**
     * The product's actual conversion loop: somebody opened a form, some of
     * them started answering, some of them finished.
     *
     * Response volume on its own cannot tell an operator whether a bad week was
     * a traffic problem or a form problem — and those have opposite fixes. This
     * is the denominator that distinguishes them, carried with a like-for-like
     * previous window so the rate can be trended rather than just stated.
     *
     * Whole days only, because that is the finest resolution the view rollup
     * preserves ({@see AggregatesFormEngagement}).
     */
    private function conversion(Carbon $start, ?Carbon $previousStart, Carbon $end): array
    {
        [$fromDay, $toDay] = $this->engagementWindow($start, $end);
        $current = $this->engagementFunnelForWindow($fromDay, $toDay);

        // Derived from the *snapped* window, not from the raw range. Snapping
        // `[previousStart, start)` independently would put `start`'s own day in
        // both windows on every hour-bucketed preset, which damps the trend
        // towards flat by comparing a period against itself.
        $previous = null;
        if ($previousStart !== null) {
            [$previousFrom, $previousTo] = $this->precedingEngagementWindow($fromDay, $toDay);
            $previous = $this->engagementFunnelForWindow($previousFrom, $previousTo, withSeries: false);
        }

        return [
            ...$current,
            'previous' => $previous === null ? null : [
                'window_start' => $previous['window_start'],
                'window_end' => $previous['window_end'],
                'views' => $previous['views'],
                'starts' => $previous['starts'],
                'completed' => $previous['completed'],
                'partial' => $previous['partial'],
                'completion_rate' => $previous['completion_rate'],
            ],
            'views_total' => $this->totalFormViews(),
        ];
    }

    /**
     * Who is actually generating the load, by name.
     *
     * Every other section of this payload is an aggregate, and aggregates hide
     * the single account that is 40% of the traffic — which is exactly the row
     * an operator needs when they are sizing infrastructure, hunting abuse, or
     * deciding who is worth a phone call. Each row carries the id the console
     * needs to link straight through to the record.
     *
     * @return array<string, mixed>
     */
    private function top(Carbon $start, Carbon $end): array
    {
        $from = $this->databaseTime($start);
        $to = $this->databaseTime($end);

        // Joined rather than `withCount`ed: this is one grouped pass over the
        // submissions in range, instead of a correlated subquery per form.
        $forms = FormSubmission::query()
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->where('form_submissions.status', FormSubmission::STATUS_COMPLETED)
            ->where('form_submissions.created_at', '>=', $from)
            ->where('form_submissions.created_at', '<', $to)
            ->groupBy('forms.id', 'forms.title', 'forms.slug')
            ->selectRaw('forms.id as id, forms.title as title, forms.slug as slug, count(*) as total')
            ->orderByDesc('total')
            ->orderBy('forms.id')
            ->limit(self::TOP_LIMIT)
            ->get()
            ->map(fn ($row) => [
                'key' => (string) $row->id,
                'label' => (string) ($row->title ?? ''),
                'slug' => (string) ($row->slug ?? ''),
                'count' => (int) $row->total,
            ])
            ->all();

        $workspaces = FormSubmission::query()
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->join('workspaces', 'workspaces.id', '=', 'forms.workspace_id')
            ->where('form_submissions.status', FormSubmission::STATUS_COMPLETED)
            ->where('form_submissions.created_at', '>=', $from)
            ->where('form_submissions.created_at', '<', $to)
            ->groupBy('workspaces.id', 'workspaces.name')
            ->selectRaw('workspaces.id as id, workspaces.name as name, count(*) as total')
            ->orderByDesc('total')
            ->orderBy('workspaces.id')
            ->limit(self::TOP_LIMIT)
            ->get()
            ->map(fn ($row) => [
                'key' => (string) $row->id,
                'label' => (string) ($row->name ?? ''),
                'count' => (int) $row->total,
            ])
            ->all();

        return [
            'forms' => $forms,
            'workspaces' => $workspaces,
        ];
    }

    /**
     * The parts of the platform that fail quietly.
     *
     * A failed integration, a failed AI generation and a full disk are all
     * invisible in every other number here — submissions still get recorded
     * while the delivery that was supposed to follow them never happens. These
     * are the counters that turn a support ticket into something an operator
     * could have seen first.
     *
     * @return array<string, mixed>
     */
    private function health(Carbon $start, Carbon $end, Carbon $now): array
    {
        return [
            'integrations' => $this->integrationHealth($start, $end, $now),
            'ai' => $this->aiHealth($start, $end),
            'signing' => $this->signingHealth($start, $end),
            'storage' => $this->storageHealth(),
        ];
    }

    /**
     * Whether documents sent out for signature actually come back.
     *
     * A signing request that stalls looks like nothing at all from every other
     * angle: the submission was recorded, no error was raised, and the customer
     * is simply waiting. The statuses that matter are the terminal failures —
     * a bounced invitation never reached a human, and an expired one ran out of
     * time — because those are the ones somebody has to chase.
     *
     * @return array<string, mixed>
     */
    private function signingHealth(Carbon $start, Carbon $end): array
    {
        if (!Schema::hasTable('form_submission_participants')) {
            return ['available' => false];
        }

        $row = DB::table('form_submission_participants')
            ->where('created_at', '>=', $this->databaseTime($start))
            ->where('created_at', '<', $this->databaseTime($end))
            // A superseded row is a previous pass of a document that was sent
            // round again; counting it would inflate both the numerator and the
            // denominator with the same journey twice.
            ->where('status', '!=', FormSubmissionParticipant::STATUS_SUPERSEDED)
            ->selectRaw(implode(', ', [
                'count(*) as total',
                'sum(case when status = ? then 1 else 0 end) as completed',
                'sum(case when status = ? then 1 else 0 end) as declined',
                'sum(case when status = ? then 1 else 0 end) as expired',
                'sum(case when status = ? then 1 else 0 end) as bounced',
                'sum(case when first_viewed_at is not null then 1 else 0 end) as viewed',
            ]), [
                FormSubmissionParticipant::STATUS_COMPLETED,
                FormSubmissionParticipant::STATUS_DECLINED,
                FormSubmissionParticipant::STATUS_EXPIRED,
                FormSubmissionParticipant::STATUS_BOUNCED,
            ])
            ->first();

        $total = (int) ($row->total ?? 0);
        $completed = (int) ($row->completed ?? 0);
        $bounced = (int) ($row->bounced ?? 0);
        $expired = (int) ($row->expired ?? 0);

        return [
            'available' => true,
            'total' => $total,
            'completed' => $completed,
            'viewed' => (int) ($row->viewed ?? 0),
            'declined' => (int) ($row->declined ?? 0),
            'expired' => $expired,
            'bounced' => $bounced,
            'completion_rate' => $total > 0 ? round($completed / $total, 4) : null,
            // Undeliverable or timed-out: the two outcomes that are nobody's
            // decision and everybody's problem.
            'stalled_rate' => $total > 0 ? round(($bounced + $expired) / $total, 4) : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function integrationHealth(Carbon $start, Carbon $end, Carbon $now): array
    {
        // Never reach past the retention horizon — see the constant.
        $horizon = $now->copy()->subDays(self::INTEGRATION_RETENTION_DAYS);
        $effectiveStart = $start->greaterThan($horizon) ? $start : $horizon;
        $truncated = $start->lessThan($horizon);

        $row = FormIntegrationsEvent::query()
            ->where('created_at', '>=', $this->databaseTime($effectiveStart))
            ->where('created_at', '<', $this->databaseTime($end))
            ->selectRaw(implode(', ', [
                'count(*) as total',
                'sum(case when status = ? then 1 else 0 end) as success',
                'sum(case when status = ? then 1 else 0 end) as error',
                'sum(case when status = ? then 1 else 0 end) as skipped',
            ]), [
                FormIntegrationsEvent::STATUS_SUCCESS,
                FormIntegrationsEvent::STATUS_ERROR,
                FormIntegrationsEvent::STATUS_SKIPPED,
            ])
            ->first();

        $total = (int) ($row->total ?? 0);
        $error = (int) ($row->error ?? 0);
        $success = (int) ($row->success ?? 0);

        // Skipped runs are a configuration outcome, not a delivery attempt, so
        // they are reported but kept out of the failure rate's denominator —
        // counting them would dilute a real outage into a healthy-looking number.
        $attempted = $success + $error;

        return [
            'window_start' => $effectiveStart->toIso8601String(),
            'retention_days' => self::INTEGRATION_RETENTION_DAYS,
            'truncated' => $truncated,
            'total' => $total,
            'success' => $success,
            'error' => $error,
            'skipped' => (int) ($row->skipped ?? 0),
            'failure_rate' => $attempted > 0 ? round($error / $attempted, 4) : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function aiHealth(Carbon $start, Carbon $end): array
    {
        $from = $this->databaseTime($start);
        $to = $this->databaseTime($end);

        $row = AiFormCompletion::query()
            ->where('created_at', '>=', $from)
            ->where('created_at', '<', $to)
            ->selectRaw(implode(', ', [
                'count(*) as total',
                'sum(case when status = ? then 1 else 0 end) as completed',
                'sum(case when status = ? then 1 else 0 end) as failed',
            ]), [AiFormCompletion::STATUS_COMPLETED, AiFormCompletion::STATUS_FAILED])
            ->first();

        $total = (int) ($row->total ?? 0);
        $failed = (int) ($row->failed ?? 0);
        $completed = (int) ($row->completed ?? 0);
        $settled = $completed + $failed;

        $byType = AiFormCompletion::query()
            ->where('created_at', '>=', $from)
            ->where('created_at', '<', $to)
            ->groupBy('type')
            ->selectRaw('type, count(*) as total')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($entry) => [
                'key' => (string) ($entry->type ?? 'unknown'),
                'count' => (int) $entry->total,
            ])
            ->all();

        // Why they failed, in the kinds an operator acts on differently: an
        // unavailable provider is the OpenAI account (credit, limits, key), a
        // busy one clears by itself, and a failed generation is ours to read.
        // Rows from before the kinds were recorded have none.
        $byErrorCode = AiFormCompletion::query()
            ->where('created_at', '>=', $from)
            ->where('created_at', '<', $to)
            ->where('status', AiFormCompletion::STATUS_FAILED)
            ->groupBy('error_code')
            ->selectRaw('error_code, count(*) as total')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($entry) => [
                'key' => (string) ($entry->error_code ?? self::AI_UNCLASSIFIED),
                'count' => (int) $entry->total,
            ])
            ->all();

        return [
            'total' => $total,
            'completed' => $completed,
            'failed' => $failed,
            // Pending and processing rows have not failed yet; excluding them
            // stops a queue backlog from reading as a spike in errors.
            'failure_rate' => $settled > 0 ? round($failed / $settled, 4) : null,
            'by_type' => $byType,
            'by_error_code' => $byErrorCode,
            'daily' => $this->aiDaily($start, $end),
            'chat' => $this->aiChatOutcomes($from, $to),
        ];
    }

    /**
     * The last {@see self::AI_DAILY_DAYS} days of the window, one row per
     * business day that had an AI request, newest first, with the failures
     * by kind.
     *
     * An outage is a run of days, not a rate: the 2026-09-30 one was a whole
     * day of failures that a 90-day failure rate of 5% hid completely.
     *
     * @return list<array{date: string, total: int, completed: int, failed: int, codes: array<string, int>}>
     */
    private function aiDaily(Carbon $start, Carbon $end): array
    {
        $first = $end->copy()->setTimezone(self::TIMEZONE)->startOfDay()->subDays(self::AI_DAILY_DAYS - 1);
        $first = $first->greaterThan($start) ? $first : $start->copy();

        $days = [];

        AiFormCompletion::query()
            ->where('created_at', '>=', $this->databaseTime($first))
            ->where('created_at', '<', $this->databaseTime($end))
            ->select(['created_at', 'status', 'error_code'])
            ->toBase()
            ->get()
            ->each(function ($row) use (&$days): void {
                $date = Carbon::parse($row->created_at, (string) config('app.timezone', 'UTC'))
                    ->setTimezone(self::TIMEZONE)
                    ->toDateString();
                $day = $days[$date] ?? ['date' => $date, 'total' => 0, 'completed' => 0, 'failed' => 0, 'codes' => []];

                $day['total']++;
                if ($row->status === AiFormCompletion::STATUS_COMPLETED) {
                    $day['completed']++;
                } elseif ($row->status === AiFormCompletion::STATUS_FAILED) {
                    $day['failed']++;
                    $code = (string) ($row->error_code ?? self::AI_UNCLASSIFIED);
                    $day['codes'][$code] = ($day['codes'][$code] ?? 0) + 1;
                }

                $days[$date] = $day;
            });

        krsort($days);

        return array_values($days);
    }

    /**
     * What the editor's chat conversations actually ended in.
     *
     * `failure_rate` above only sees generations that threw. A turn that
     * completes cleanly and tells the owner "I do not know, write to support"
     * is a success by every counter on this dashboard, and is the single
     * outcome most worth watching: it is the assistant reaching the edge of
     * what it was told, which is exactly what happened to the customer this
     * whole line of work came from.
     *
     * The assistant's product knowledge is hand-written into its prompt and it
     * cannot look anything up. Whether that is worth fixing depends on a number
     * nobody has ever measured — a few percent of turns is a rounding error,
     * a third of them is a missing feature — so this reports it rather than
     * guessing at it.
     *
     * Three independent facts, deliberately not collapsed into one bucket:
     *
     *   turns          completed chat turns in the window
     *   answered_only  the turn left the form untouched: words back, no edit
     *   handed_off     the answer named the support mailbox
     *
     * `answered_only` is the closest thing here to the founding incident's
     * signature — four turns in nine minutes that produced prose and left the
     * form untouched. It is the wider of the two signals and the one to read
     * for the "is grounding worth building" question, because `handed_off`
     * only ever counts turns where the assistant *knew* it was stuck. A turn
     * that invents a confident wrong answer, which is what actually happened,
     * hands off to nobody and is invisible in that column.
     *
     * It is read from the turn's own record of what it changed rather than from
     * `refund_reason`, which would be the obvious source and is the wrong one:
     * no-change refunds stop at a cap per owner per month, and past the cap the
     * column stays null. A refund-derived count therefore stops seeing an owner
     * at precisely the point they have asked seven fruitless questions.
     *
     * `handed_off` **overlaps** the other two and is not a subset of either. A
     * turn can rename a field and still point at support for the billing
     * question that came with it. Reported side by side so a reader can cross
     * them, because forcing them into exclusive buckets would invent a
     * precision the data does not have.
     *
     * The mailbox is the classifier because the prompt makes it the only one
     * the assistant may write, and instructs it to hand over by name when it
     * has no grounds for an answer. It is read from the same config the prompt
     * renders from, so changing the address cannot silently zero this metric.
     *
     * @return array<string, mixed>
     */
    private function aiChatOutcomes(string $from, string $to): array
    {
        $supportEmail = (string) config('formy.support_email');

        $base = fn () => AiFormCompletion::query()
            ->where('type', AiFormCompletion::TYPE_FORM_CHAT)
            ->where('status', AiFormCompletion::STATUS_COMPLETED)
            ->where('created_at', '>=', $from)
            ->where('created_at', '<', $to);

        $row = $base()
            ->selectRaw(implode(', ', [
                'count(*) as turns',
                // `result` is a json column. Postgres and sqlite both accept an
                // explicit cast to text, which keeps one code path across prod
                // and the test suite; a json operator would not survive sqlite.
                'sum(case when cast(result as text) like ? then 1 else 0 end) as handed_off',
            ]), ['%' . $supportEmail . '%'])
            ->first();

        // Read from the turn's own record of what it did, not from whether the
        // owner got their credit back. The no-change refund is capped per owner
        // per month; past the cap the turn is charged and `refund_reason` stays
        // null, so a refund-derived count goes blind at exactly the point an
        // owner has asked seven fruitless questions in a row. It would censor
        // the most stuck people out of the measurement built to find them.
        //
        // Counted in PHP rather than by the database on purpose. The obvious
        // query is `whereJsonLength('result->changes', 0)`, which compiles to
        // `jsonb_array_length(...)` on Postgres and raises "cannot get array
        // length of a scalar" the moment one row holds anything but an array
        // there — taking down the whole dashboard, cached, for every reader.
        // Matching on the serialised text instead would dodge that but pin the
        // metric to `json_encode` key order, so reordering the payload would
        // silently zero it. Streaming the column and asking PHP is immune to
        // both, and this endpoint is cached.
        //
        // A turn holding proposals is excluded on the same grounds the refund
        // logic excludes it: the work exists and is waiting on a decision, so
        // the form is untouched by agreement rather than by failure.
        //
        // Anything that is not an explicit empty list is left out, including a
        // missing or unreadable `result`. An unrecorded turn is not evidence
        // that nothing happened.
        $answeredOnly = 0;

        // Timeline per owner, so a run of fruitless turns can be told from the
        // same number of them scattered across a fortnight. Only the two facts
        // the scan needs are kept, not the rows.
        $timeline = [];

        $base()->select(['id', 'user_id', 'created_at', 'result'])->lazyById(500)->each(
            function ($turn) use (&$answeredOnly, &$timeline) {
                $wentNowhere = self::turnChangedNothing($turn->result);

                if ($wentNowhere) {
                    $answeredOnly++;
                }

                if ($turn->user_id !== null) {
                    $timeline[$turn->user_id][] = [
                        Carbon::parse($turn->created_at)->getTimestamp(),
                        $wentNowhere,
                    ];
                }
            }
        );

        $stuck = self::stuckRuns($timeline);

        $turns = (int) ($row->turns ?? 0);
        $handedOff = (int) ($row->handed_off ?? 0);

        return [
            'turns' => $turns,
            'answered_only' => $answeredOnly,
            'answered_only_rate' => $turns > 0 ? round($answeredOnly / $turns, 4) : null,
            'handed_off' => $handedOff,
            'handed_off_rate' => $turns > 0 ? round($handedOff / $turns, 4) : null,
            'stuck_runs' => $stuck['runs'],
            'stuck_owners' => $stuck['owners'],
        ];
    }

    /**
     * Did this turn leave the form exactly as the owner left it?
     *
     * Anything that is not an explicit pair of empty lists is a no. A missing,
     * malformed or unreadable `result` is not evidence that nothing happened,
     * and a turn holding proposals produced work that is waiting on a decision.
     */
    private static function turnChangedNothing(mixed $result): bool
    {
        $decoded = is_string($result) ? json_decode($result, true) : $result;

        if (! is_array($decoded)) {
            return false;
        }

        return ($decoded['changes'] ?? null) === [] && ($decoded['proposals'] ?? null) === [];
    }

    /**
     * Runs of consecutive turns, by one owner, that all went nowhere.
     *
     * `answered_only` counts fruitless turns; this counts fruitless *stretches*,
     * and the difference is the whole point. Ten scattered no-change turns
     * across ten owners is ten people asking questions and getting answers,
     * which is the feature working. Ten in a row from one owner is somebody
     * drowning. Both report the same `answered_only`, and only this tells them
     * apart.
     *
     * A turn that changed something ends the run: the conversation recovered,
     * whatever happened before it. A long enough silence ends it too, because
     * two questions a week apart are two questions, not a struggle — the gap is
     * measured against the previous turn rather than the run's start, so a slow
     * but unbroken back-and-forth still counts.
     *
     * The three-turn threshold is the client-side offer's
     * `REPEAT_INTENT_MIN_ASKS`, so this counts roughly the situations where the
     * product decides to offer a human. It is deliberately **not** the same
     * measurement: the client also requires the asks to share a topic, which
     * needs the prompt text and a tokenizer this has no business duplicating.
     * Read this as an upper bound on how often an owner is stuck, and expect it
     * to sit above the number of offers actually shown.
     *
     * @param  array<int|string, array<int, array{0: int, 1: bool}>>  $timeline
     * @return array{runs: int, owners: int}
     */
    private static function stuckRuns(array $timeline): array
    {
        $runs = 0;
        $owners = 0;

        foreach ($timeline as $turns) {
            // Streaming by primary key is time-ordered in practice but not by
            // contract, and a backfilled row would silently scramble a run.
            usort($turns, fn (array $a, array $b) => $a[0] <=> $b[0]);

            $run = 0;
            $previousAt = null;
            $ownerCounted = false;

            foreach ($turns as [$at, $wentNowhere]) {
                if (! $wentNowhere) {
                    $run = 0;
                } elseif ($previousAt !== null && ($at - $previousAt) <= self::STUCK_RUN_MAX_GAP_SECONDS) {
                    $run++;
                } else {
                    $run = 1;
                }

                $previousAt = $at;

                // Counted as the run reaches the threshold, not on every turn
                // past it, so one long struggle is one run rather than six.
                if ($run === self::STUCK_RUN_MIN_TURNS) {
                    $runs++;

                    if (! $ownerCounted) {
                        $owners++;
                        $ownerCounted = true;
                    }
                }
            }
        }

        return ['runs' => $runs, 'owners' => $owners];
    }

    /**
     * @return array<string, mixed>
     */
    private function storageHealth(): array
    {
        if (!Schema::hasColumn('workspaces', 'storage_used_bytes')) {
            return ['available' => false];
        }

        return [
            'available' => true,
            ...\App\Service\Storage\WorkspaceStorageService::committedUsageSummary(self::TOP_LIMIT),
        ];
    }

    /**
     * Sign-up cohorts and how much of each one is still here.
     *
     * The recency histogram in {@see retention()} answers "how much of the base
     * is warm", which a big month of new sign-ups flatters automatically. This
     * answers the harder question — whether the people who joined in March are
     * still using the product — by grouping on join month and reading the same
     * `last_seen_at` signal per cohort.
     *
     * It is deliberately *not* presented as a retention triangle: reconstructing
     * one needs per-period activity history, and `last_seen_at` keeps only the
     * most recent visit. So each cohort reports its current state, which is a
     * claim the data can actually support.
     *
     * @return array<string, mixed>
     */
    private function cohorts(Carbon $now): array
    {
        $months = 12;
        $firstCohort = $now->copy()->startOfMonth()->subMonths($months - 1);

        $monthExpression = $this->monthBucketSql('created_at');

        $rows = User::query()
            ->where('created_at', '>=', $this->databaseTime($firstCohort))
            ->groupByRaw($monthExpression)
            ->selectRaw(implode(', ', [
                "{$monthExpression} as cohort",
                'count(*) as total',
                'sum(case when last_seen_at is not null and last_seen_at >= ? then 1 else 0 end) as active_30d',
                'sum(case when last_seen_at is not null then 1 else 0 end) as seen_ever',
            ]), [$this->ago($now, 30)])
            ->get()
            ->keyBy(fn ($row) => (string) $row->cohort);

        $cohorts = [];
        for ($offset = 0; $offset < $months; $offset++) {
            $month = $firstCohort->copy()->addMonths($offset);
            $key = $month->format('Y-m');
            $row = $rows->get($key);
            $total = (int) ($row->total ?? 0);
            $active = (int) ($row->active_30d ?? 0);

            $cohorts[] = [
                'cohort' => $key,
                'started_at' => $month->toIso8601String(),
                'users' => $total,
                'active_30d' => $active,
                'activated' => (int) ($row->seen_ever ?? 0),
                'retention' => $total > 0 ? round($active / $total, 4) : null,
                // The current month is still recruiting, so its retention is
                // measured against a cohort that is not finished forming.
                'partial' => $month->isSameMonth($now),
            ];
        }

        return [
            'granularity' => 'month',
            'active_window_days' => 30,
            'items' => $cohorts,
        ];
    }

    /**
     * `YYYY-MM` bucket key for the current driver.
     *
     * SQLite (tests) has no `to_char`, PostgreSQL (production) has no
     * `strftime`, and getting this wrong is a hard SQL error rather than a
     * wrong number — so the dialect is chosen explicitly, the same way the
     * rest of this controller handles driver differences.
     */
    private function monthBucketSql(string $column): string
    {
        return match (DB::connection()->getDriverName()) {
            'sqlite' => "strftime('%Y-%m', {$column})",
            'mysql', 'mariadb' => "DATE_FORMAT({$column}, '%Y-%m')",
            default => "to_char({$column}, 'YYYY-MM')",
        };
    }
}
