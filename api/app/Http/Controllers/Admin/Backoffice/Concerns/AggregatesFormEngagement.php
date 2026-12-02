<?php

namespace App\Http\Controllers\Admin\Backoffice\Concerns;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Platform-wide view / response engagement, shared by the overview and the
 * trends tab so the two tabs can never publish different completion rates.
 *
 * ## Why views are day-granular, and why that is not a shortcut
 *
 * A view is recorded as a row in `form_views`, but `forms:database-cleanup`
 * runs **hourly** and *moves* those rows into the `form_statistics` rollup —
 * it aggregates by `DATE(created_at)`, writes the day total, then deletes the
 * rows it just folded in. So at any moment `form_views` holds roughly the last
 * hour and everything older exists only as a per-day total.
 *
 * Two consequences drive the shape of this file:
 *
 *  1. **A view total must read both tables.** Either one alone is a fraction
 *     of the truth. This is exactly how `Form::scopeWithTotalViews()` defines
 *     `views_count`, so the platform numbers reconcile with the per-form page.
 *     Because the cleanup *deletes* what it rolls up, summing the two cannot
 *     double-count.
 *  2. **Sub-day view buckets do not exist and cannot be invented.** Once an
 *     hour has been rolled up, the hour it belonged to is gone. So this returns
 *     a *daily* series regardless of the caller's bucket size, and callers on a
 *     finer granularity are expected to say "daily" on the axis rather than
 *     fabricate a shape the data cannot support.
 *
 * ## Day basis
 *
 * The rollup keys days by `DATE(created_at)` in database (UTC) time, and that
 * decision is already baked into historical rows — re-cutting them to the
 * business timezone is not possible after the fact. Views therefore use UTC
 * days, matching both the rollup and the per-form admin page an operator would
 * cross-check against. Submissions counted *alongside* views here use the same
 * boundaries, so the ratio of the two is internally consistent even though the
 * sign-up series elsewhere in the payload uses business-local days.
 */
trait AggregatesFormEngagement
{
    /**
     * Both view scalars the overview needs — all-time and the window — in one
     * statement, as four scalar subqueries off a single from-less select.
     *
     * @return array{total: int, window: int}
     */
    protected function formViewTotals(Carbon $fromDay, Carbon $toDay): array
    {
        $from = $fromDay->copy()->startOfDay();
        $to = $toDay->copy()->endOfDay();
        $views = $this->statisticsViewsSql();

        $row = DB::query()
            ->selectRaw(
                '(SELECT COUNT(*) FROM form_views) as raw_total, ' .
                '(SELECT COALESCE(SUM(' . $views . '), 0) FROM form_statistics) as rolled_total, ' .
                '(SELECT COUNT(*) FROM form_views WHERE created_at >= ? AND created_at <= ?) as raw_window, ' .
                '(SELECT COALESCE(SUM(' . $views . '), 0) FROM form_statistics ' .
                'WHERE date >= ? AND date <= ?) as rolled_window',
                [$from, $to, $from->toDateString(), $to->toDateString()]
            )
            ->first();

        return [
            'total' => (int) ($row->raw_total ?? 0) + (int) ($row->rolled_total ?? 0),
            'window' => (int) ($row->raw_window ?? 0) + (int) ($row->rolled_window ?? 0),
        ];
    }

    /**
     * Total views ever recorded, across both storage tiers, in one round trip.
     *
     * The overview is on a strict query budget (its test enforces one), so the
     * two tiers are read as scalar subqueries off a single from-less select
     * rather than as two statements.
     */
    protected function totalFormViews(): int
    {
        $row = DB::query()
            ->selectRaw(
                '(SELECT COUNT(*) FROM form_views) as raw_views, ' .
                '(SELECT COALESCE(SUM(' . $this->statisticsViewsSql() . '), 0) FROM form_statistics) as rolled_views'
            )
            ->first();

        return (int) ($row->raw_views ?? 0) + (int) ($row->rolled_views ?? 0);
    }

    /**
     * Views recorded across the inclusive day span `[$fromDay, $toDay]`.
     *
     * Whole days only — the rollup cannot be cut finer — and again a single
     * statement so a caller can afford to ask for this next to everything else
     * it needs.
     */
    protected function formViewsBetween(Carbon $fromDay, Carbon $toDay): int
    {
        $from = $fromDay->copy()->startOfDay();
        $to = $toDay->copy()->endOfDay();

        $row = DB::query()
            ->selectRaw(
                '(SELECT COUNT(*) FROM form_views WHERE created_at >= ? AND created_at <= ?) as raw_views, ' .
                '(SELECT COALESCE(SUM(' . $this->statisticsViewsSql() . '), 0) FROM form_statistics ' .
                'WHERE date >= ? AND date <= ?) as rolled_views',
                [$from, $to, $from->toDateString(), $to->toDateString()]
            )
            ->first();

        return (int) ($row->raw_views ?? 0) + (int) ($row->rolled_views ?? 0);
    }

    /**
     * Per-day view counts for the inclusive day span `[$fromDay, $toDay]`,
     * zero-filled so a quiet day reads as nought rather than as a gap.
     *
     * Both tiers are unioned into a single grouped statement; summing them per
     * day is safe because the cleanup deletes what it rolls up, so a day is
     * never represented in both.
     *
     * @return array<string, int> `Y-m-d` => views
     */
    protected function dailyFormViews(Carbon $fromDay, Carbon $toDay): array
    {
        $from = $fromDay->copy()->startOfDay();
        $to = $toDay->copy()->endOfDay();

        $totals = DB::query()
            ->fromSub(
                DB::table('form_views')
                    ->whereBetween('created_at', [$from, $to])
                    ->selectRaw('date(created_at) as day, count(*) as total')
                    ->groupByRaw('date(created_at)')
                    ->unionAll(
                        DB::table('form_statistics')
                            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
                            ->selectRaw('date as day, ' . $this->statisticsViewsSql() . ' as total')
                    ),
                'view_days'
            )
            ->groupBy('day')
            ->selectRaw('day, SUM(total) as total')
            ->pluck('total', 'day');

        $normalised = collect($totals)
            ->mapWithKeys(fn ($value, $key) => [Carbon::parse((string) $key)->toDateString() => (int) $value]);

        $days = [];
        $cursor = $from->copy();
        while ($cursor->lessThanOrEqualTo($to)) {
            $date = $cursor->toDateString();
            $days[$date] = $normalised[$date] ?? 0;
            $cursor->addDay();
        }

        return $days;
    }

    /**
     * Submission outcomes over the inclusive day span, in one statement.
     *
     * @return array{starts: int, completed: int, partial: int}
     */
    protected function submissionOutcomes(Carbon $fromDay, Carbon $toDay): array
    {
        $row = FormSubmission::query()
            ->whereBetween('created_at', [$fromDay->copy()->startOfDay(), $toDay->copy()->endOfDay()])
            ->selectRaw(implode(', ', [
                'count(*) as starts',
                'sum(case when status = ? then 1 else 0 end) as completed',
                'sum(case when status = ? then 1 else 0 end) as partial',
            ]), [FormSubmission::STATUS_COMPLETED, FormSubmission::STATUS_PARTIAL])
            ->first();

        return [
            'starts' => (int) ($row->starts ?? 0),
            'completed' => (int) ($row->completed ?? 0),
            'partial' => (int) ($row->partial ?? 0),
        ];
    }

    /**
     * The `form_statistics.data->views` extraction in the current dialect.
     * Delegates to the model so there is one spelling of it in the codebase.
     */
    private function statisticsViewsSql(): string
    {
        return Form::statisticsViewsExpression(DB::connection()->getDriverName());
    }

    /**
     * Day-aligned window bounds for a requested range.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    protected function engagementWindow(Carbon $start, Carbon $end): array
    {
        $fromDay = $start->copy()->startOfDay();
        $toDay = $end->copy()->subSecond()->endOfDay();

        if ($toDay->lessThan($fromDay)) {
            $toDay = $fromDay->copy()->endOfDay();
        }

        return [$fromDay, $toDay];
    }

    /**
     * The response funnel over a whole number of days.
     *
     * Snaps the requested range outward to day boundaries — views cannot be
     * sliced finer, see the class docblock — and answers for that span.
     *
     * @return array<string, mixed>
     */
    protected function engagementFunnel(Carbon $start, Carbon $end, bool $withSeries = true): array
    {
        [$fromDay, $toDay] = $this->engagementWindow($start, $end);

        return $this->engagementFunnelForWindow($fromDay, $toDay, $withSeries);
    }

    /**
     * The funnel for an explicit, inclusive whole-day span.
     *
     * Exposed separately so a caller comparing two periods can derive the
     * earlier one from the *snapped* current window. Re-snapping the raw
     * `[previousStart, start)` instead double-counts a day whenever `start` is
     * not midnight-aligned — which is every hour-bucketed range — because
     * `endOfDay(start - 1s)` and `startOfDay(start)` are then the same day.
     *
     * `starts` counts every submission row the form ever opened a record for —
     * partial *and* completed — which is the only honest denominator for
     * "abandoned": a partial that was later completed is one journey, not two,
     * and `partial` here is strictly the ones still sitting unfinished.
     *
     * @return array<string, mixed>
     */
    protected function engagementFunnelForWindow(Carbon $fromDay, Carbon $toDay, bool $withSeries = true): array
    {
        if ($withSeries) {
            $daily = $this->dailyFormViews($fromDay, $toDay);
            $views = array_sum($daily);
        } else {
            $daily = null;
            $views = $this->formViewsBetween($fromDay, $toDay);
        }

        $outcomes = $this->submissionOutcomes($fromDay, $toDay);
        $starts = $outcomes['starts'];
        $completed = $outcomes['completed'];
        $partial = $outcomes['partial'];

        return [
            // Plain dates, inclusive, in the same frame `day_basis` advertises
            // and the daily series is keyed by. An ISO instant here carried the
            // business-timezone offset, which a UTC-pinned formatter then
            // rendered as the previous calendar day — a header that disagreed
            // with the bars underneath it.
            'window_start' => $fromDay->toDateString(),
            'window_end' => $toDay->toDateString(),
            'day_basis' => 'utc',
            'views' => $views,
            'starts' => $starts,
            'completed' => $completed,
            'partial' => $partial,
            // A rate needs a denominator that was actually observed. No views
            // means "we cannot say", which is not the same as a 0% rate.
            'completion_rate' => $views > 0 ? round($completed / $views, 4) : null,
            'start_rate' => $views > 0 ? round($starts / $views, 4) : null,
            'abandon_rate' => $starts > 0 ? round($partial / $starts, 4) : null,
            'daily' => $daily === null ? null : array_map(
                fn ($date, $count) => ['date' => $date, 'views' => $count],
                array_keys($daily),
                array_values($daily),
            ),
        ];
    }

    /**
     * The whole-day span immediately before `[$fromDay, $toDay]`, of the same
     * length — adjacent, never overlapping.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    protected function precedingEngagementWindow(Carbon $fromDay, Carbon $toDay): array
    {
        // Both ends normalised to midnight before the subtraction: `$toDay` is
        // an end-of-day, and Carbon 3's `diffInDays()` returns a *float*, so
        // measuring 00:00:00 against 23:59:59 yields 0.999… — which then makes
        // `subDays()` land mid-day and stretches the window by an extra date.
        $days = (int) $fromDay->copy()->startOfDay()
            ->diffInDays($toDay->copy()->startOfDay()) + 1;
        $days = max(1, $days);

        $previousTo = $fromDay->copy()->subDay()->endOfDay();
        $previousFrom = $previousTo->copy()->startOfDay()->subDays($days - 1);

        return [$previousFrom, $previousTo];
    }
}
