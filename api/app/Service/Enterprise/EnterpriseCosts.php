<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Where a contract's pools are heading, and what the contract earns against
 * what it costs to serve. Estimates for staff, never billed: the AI cost is
 * the providers' price of the calls made in the contract's workspaces, and
 * messaging, infrastructure and the team's hours are priced from
 * `enterprise.costs`.
 */
final class EnterpriseCosts
{
    public function __construct(
        private readonly EnterpriseQuota $quota,
        private readonly EnterpriseHoursBank $hours,
    ) {
    }

    /** Unknown inputs stay null, including an empty environment value. Zero is explicit. */
    public static function inputs(): array
    {
        $inputs = [];
        foreach (['usd_ils', 'sms_agorot', 'whatsapp_agorot', 'infra_ils_per_year', 'internal_hour_ils'] as $key) {
            $value = config('enterprise.costs.' . $key);
            $inputs[$key] = is_numeric($value) && is_finite((float) $value) && (float) $value >= 0
                ? (float) $value : null;
        }

        return $inputs;
    }

    /**
     * The burn rate of each pooled metric in the current contract year, and
     * the day it runs out at that rate (null when it lasts the year).
     *
     * @return array<string, array<string, mixed>|null>
     */
    public function forecast(EnterpriseContract $contract, ?CarbonInterface $at = null): array
    {
        $at = CarbonImmutable::instance($at ?? now());
        [$start, $end] = $contract->periodFor($at);
        $until = $at->lessThan($end) ? $at : $end;
        $elapsed = max(1.0, (float) $start->diffInSeconds($until) / 86_400);
        $total = max(1.0, (float) $start->diffInSeconds($end) / 86_400);

        $result = [];
        foreach (EnterpriseContract::POOLED_METRICS as $metric) {
            if ($contract->quota($metric) === null) {
                $result[$metric] = null;

                continue;
            }

            $snapshot = $this->quota->snapshot($contract, $metric, $at);
            $perDay = (int) $snapshot['used'] / $elapsed;
            $exhaustsAt = null;
            if ($perDay > 0 && $snapshot['remaining'] !== null && $at->lessThan($end)) {
                $runsOut = $at->addSeconds((int) ceil((int) $snapshot['remaining'] / $perDay * 86_400));
                $exhaustsAt = $runsOut->lessThan($end) ? $runsOut->toIso8601String() : null;
            }

            $result[$metric] = [
                'per_day' => round($perDay, 2),
                'per_month' => round($perDay * 365.25 / 12, 1),
                'projected' => (int) round($perDay * $total),
                'limit' => $snapshot['limit'],
                'exhausts_at' => $exhaustsAt,
                'elapsed_days' => (int) floor($elapsed),
                'period_days' => (int) round($total),
                'ended' => ! $at->lessThan($end),
            ];
        }

        return $result;
    }

    /**
     * Each pooled metric's course through the contract year `$at` falls in,
     * a point per contract day (cut at UTC midnight, as the term is): the
     * units charged by the end of each day so far, the limit that day (the
     * quota plus the packs and adjustments granted by then), and from today
     * to the year's last day where the burn rate `forecast()` reports takes
     * it, ending on its `projected`. Null for a metric that is not limited.
     *
     * Index `i` of each list is day `first_day + i`; `today` is the index of
     * the day `$at` falls on, or null outside the year.
     *
     * @return array<string, array{first_day: string, today: ?int, used: list<?int>, limit: list<int>, projected: list<?int>}|null>
     */
    public function series(EnterpriseContract $contract, ?CarbonInterface $at = null): array
    {
        $at = CarbonImmutable::instance($at ?? now())->utc();
        [$start, $end] = $contract->periodFor($at);
        $firstDay = $start->utc()->startOfDay();
        $days = max(1, (int) ceil($firstDay->diffInSeconds($end) / 86_400));
        $today = $at->lt($start) || $at->gte($end) ? null : (int) floor($firstDay->diffInSeconds($at) / 86_400);
        // The rate `forecast()` reports: what was used, over the days elapsed (at least one).
        $elapsed = max(1.0, (float) $start->diffInSeconds($at->lt($end) ? $at : $end) / 86_400);

        $result = [];
        foreach (EnterpriseContract::POOLED_METRICS as $metric) {
            $quota = $contract->quota($metric);
            if ($quota === null) {
                $result[$metric] = null;

                continue;
            }

            $charged = $this->byDay(
                $this->quota->ledger($contract, $metric, $at)
                    ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
                    ->reorder()
                    ->get(['created_at', 'units']),
                $firstDay,
                $days,
            );
            $granted = $this->byDay(
                EnterpriseQuotaGrant::query()
                    ->where('enterprise_contract_id', $contract->id)
                    ->where('metric', $metric)
                    ->where('period_start', $start)
                    ->get(['created_at', 'units']),
                $firstDay,
                $days,
            );

            // Up to today when the year is under way, the whole year once it is over.
            $lastActual = $today ?? ($at->gte($end) ? $days - 1 : -1);
            $usedByToday = $today === null ? 0 : array_sum(array_slice($charged, 0, $today + 1));
            $perDay = $usedByToday / $elapsed;
            $used = $limit = $projected = [];
            $usedSoFar = $grantedSoFar = 0;
            for ($day = 0; $day < $days; $day++) {
                $usedSoFar += $charged[$day];
                $grantedSoFar += $granted[$day];
                $used[] = $day <= $lastActual ? $usedSoFar : null;
                $limit[] = max(0, $quota + $grantedSoFar);

                if ($today === null || $day < $today) {
                    $projected[] = null;
                } elseif ($day === $today) {
                    $projected[] = $usedByToday;
                } else {
                    $dayEnds = $day === $days - 1 ? $end : $firstDay->addDays($day + 1);
                    $projected[] = (int) round($usedByToday + $perDay * $at->diffInSeconds($dayEnds) / 86_400);
                }
            }

            $result[$metric] = [
                'first_day' => $firstDay->toDateString(),
                'today' => $today,
                'used' => $used,
                'limit' => $limit,
                'projected' => $projected,
            ];
        }

        return $result;
    }

    /**
     * Units per contract day, by when each row was written.
     *
     * @param  iterable<EnterpriseUsageLedgerEntry|EnterpriseQuotaGrant>  $rows
     * @return list<int>
     */
    private function byDay(iterable $rows, CarbonImmutable $firstDay, int $days): array
    {
        $totals = array_fill(0, $days, 0);
        foreach ($rows as $row) {
            $index = (int) floor($firstDay->diffInSeconds(CarbonImmutable::instance($row->created_at)->utc(), false) / 86_400);
            $totals[min($days - 1, max(0, $index))] += (int) $row->units;
        }

        return $totals;
    }

    /**
     * The providers' price of the AI calls made in the contract's workspaces
     * while they were linked, in the contract year `$at` falls in.
     *
     * @return array<string, mixed>
     */
    public function aiCost(EnterpriseContract $contract, ?CarbonInterface $at = null, bool $allPeriods = false): array
    {
        [$start, $end] = $allPeriods ? $this->term($contract) : $contract->periodFor($at);
        $rate = self::inputs()['usd_ils'];

        $query = $this->eventsDuring($contract, $start, $end);
        $row = $query === null ? null : $query
            ->selectRaw('COALESCE(SUM(cost_micros), 0) as micros, COUNT(*) as calls, SUM(CASE WHEN cost_micros IS NULL THEN 1 ELSE 0 END) as unpriced')
            ->first();

        $micros = (int) ($row->micros ?? 0);
        $usd = $micros / 1_000_000;

        return [
            'cost_micros' => $micros,
            'cost_usd' => round($usd, 2),
            'cost_agorot' => $rate === null ? null : (int) round($usd * $rate * 100),
            'calls' => (int) ($row->calls ?? 0),
            'unpriced_calls' => (int) ($row->unpriced ?? 0),
            'usd_ils' => $rate,
            'incomplete' => $rate === null || (int) ($row->unpriced ?? 0) > 0,
        ];
    }

    /**
     * Messages sent from the pool, by channel, with SMS segments and an
     * estimate of what the providers charge.
     *
     * @return array<string, mixed>
     */
    public function messagingCost(EnterpriseContract $contract, ?CarbonInterface $at = null, bool $allPeriods = false): array
    {
        $inputs = self::inputs();
        $rates = ['sms' => $inputs['sms_agorot'], 'whatsapp' => $inputs['whatsapp_agorot']];

        $byChannel = [];
        $this->quota->ledger($contract, EnterpriseContract::METRIC_MESSAGES, $at, $allPeriods)
            ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
            ->reorder()
            ->orderBy('id')
            ->select(['id', 'operation', 'units', 'meta'])
            ->chunk(2000, function ($entries) use (&$byChannel) {
                foreach ($entries as $entry) {
                    $channel = (string) $entry->operation;
                    $byChannel[$channel] ??= ['messages' => 0, 'segments' => 0, 'cost_agorot' => 0];
                    $byChannel[$channel]['messages'] += (int) $entry->units;
                    $byChannel[$channel]['segments'] += max(1, (int) (($entry->meta['segments'] ?? null) ?? 1));
                }
            });

        $total = 0;
        $missing = [];
        foreach ($byChannel as $channel => $row) {
            $billed = $channel === 'sms' ? $row['segments'] : $row['messages'];
            $rate = $rates[$channel] ?? null;
            $byChannel[$channel]['cost_agorot'] = $rate === null ? null : (int) round($billed * $rate);
            if ($rate === null) {
                $missing[] = $channel . '_agorot';
            } else {
                $total += $byChannel[$channel]['cost_agorot'];
            }
        }
        ksort($byChannel);

        return [
            'by_channel' => $byChannel,
            'cost_agorot' => $missing === [] ? $total : null,
            'known_cost_agorot' => $total,
            'missing_inputs' => $missing,
        ];
    }

    /**
     * What the contract earns (the base price, packs and hours billed past
     * the bank) against what it costs to serve, before VAT, in agorot.
     *
     * @return array<string, mixed>
     */
    public function profitability(EnterpriseContract $contract): array
    {
        $hours = $this->hours->summary($contract);
        $packs = (int) EnterpriseQuotaGrant::query()
            ->where('enterprise_contract_id', $contract->id)
            ->sum('price_agorot');

        $revenue = [
            'base_agorot' => (int) $contract->price_agorot,
            'packs_agorot' => $packs,
            'hours_agorot' => (int) $hours['overage_agorot'],
        ];
        $revenue['total_agorot'] = array_sum($revenue);

        $ai = $this->aiCost($contract, null, true);
        $messaging = $this->messagingCost($contract, null, true);
        $years = max(1, count($contract->periods()));
        $workedHalfHours = (int) EnterpriseHoursEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('status', EnterpriseHoursEntry::STATUS_DONE)
            ->sum('actual_half_hours');

        $inputs = self::inputs();
        $missing = array_keys(array_filter($inputs, static fn ($value) => $value === null));
        if ($ai['unpriced_calls'] > 0) {
            $missing[] = 'ai_pricing';
        }
        $missing = array_values(array_unique(array_merge($missing, $messaging['missing_inputs'])));
        $costs = [
            'ai_agorot' => $ai['incomplete'] ? null : $ai['cost_agorot'],
            'messaging_agorot' => $messaging['cost_agorot'],
            'infra_agorot' => $inputs['infra_ils_per_year'] === null ? null : (int) round($inputs['infra_ils_per_year'] * 100 * $years),
            'hours_agorot' => $inputs['internal_hour_ils'] === null ? null : (int) round($workedHalfHours * $inputs['internal_hour_ils'] * 50),
        ];
        $knownCosts = array_sum($costs) + ($ai['incomplete'] ? ($ai['cost_agorot'] ?? 0) : 0)
            + ($messaging['cost_agorot'] === null ? $messaging['known_cost_agorot'] : 0);
        $costs['total_agorot'] = $missing === [] ? array_sum($costs) : null;

        $margin = $costs['total_agorot'] === null ? null : $revenue['total_agorot'] - $costs['total_agorot'];

        return [
            'revenue' => $revenue,
            'costs' => $costs,
            'margin_agorot' => $margin,
            'margin_percent' => $margin !== null && $revenue['total_agorot'] > 0 ? round($margin * 100 / $revenue['total_agorot'], 1) : null,
            'incomplete' => $missing !== [],
            'financial_review_deferred' => app(EnterpriseContractReadiness::class)->financialReviewDeferred($contract),
            'missing_inputs' => $missing,
            'known_costs_agorot' => $knownCosts,
            'ai' => $ai,
            'messaging' => $messaging,
            'worked_hours' => $workedHalfHours / 2,
            'assumptions' => $inputs,
            'infra_basis' => 'assumption',
        ];
    }

    /**
     * The AI usage events of the contract's workspaces while each was linked
     * and inside `[$start, $end)`. Null when it had no workspaces then.
     */
    private function eventsDuring(EnterpriseContract $contract, CarbonInterface $start, CarbonInterface $end): ?Builder
    {
        $links = EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $contract->enterprise_customer_id)
            ->where('linked_at', '<', $end)
            ->where(fn ($query) => $query->whereNull('unlinked_at')->orWhere('unlinked_at', '>', $start))
            ->get(['workspace_id', 'linked_at', 'unlinked_at']);

        if ($links->isEmpty()) {
            return null;
        }

        return DB::table('ai_usage_events')->where(function (Builder $query) use ($links, $start, $end) {
            foreach ($links as $link) {
                $from = $link->linked_at->greaterThan($start) ? $link->linked_at : $start;
                $to = $link->unlinked_at !== null && $link->unlinked_at->lessThan($end) ? $link->unlinked_at : $end;
                $query->orWhere(fn (Builder $window) => $window
                    ->where('workspace_id', $link->workspace_id)
                    ->where('created_at', '>=', $from)
                    ->where('created_at', '<', $to));
            }
        });
    }

    /** @return array{0: CarbonImmutable, 1: CarbonImmutable} */
    private function term(EnterpriseContract $contract): array
    {
        $periods = $contract->periods();
        if ($periods === []) {
            return $contract->periodFor();
        }

        return [$periods[0][0], $periods[array_key_last($periods)][1]];
    }
}
