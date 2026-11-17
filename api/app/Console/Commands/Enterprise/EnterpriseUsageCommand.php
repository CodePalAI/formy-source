<?php

namespace App\Console\Commands\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseQuota;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Where an enterprise customer's pooled quotas stand, read straight from the
 * tables, and whether each contract year's counter agrees with its ledger
 * and grants.
 *
 *   php artisan formy:enterprise:usage btl
 *   php artisan formy:enterprise:usage btl --contract=12 --all-periods
 *   php artisan formy:enterprise:usage btl --recent=50
 *
 * The counter is what a charge is guarded against; the ledger rows still
 * charged and the grants are what it must add up to. They part only through
 * a bug or a hand edit, and then the meters, the alerts and the AI pause are
 * wrong together. The command changes nothing, and exits 1 when a year
 * disagrees.
 */
class EnterpriseUsageCommand extends Command
{
    private const MAX_RECENT = 500;

    protected $signature = 'formy:enterprise:usage
                            {customer : The customer\'s slug or id}
                            {--contract= : One of the customer\'s contract ids (default: the current contract)}
                            {--all-periods : Every contract year, not only the current one}
                            {--recent=15 : How many of the latest ledger rows to list, 0 for none}';

    protected $description = 'Show an enterprise customer\'s pooled usage and check its counters against the ledger';

    public function handle(EnterpriseContracts $contracts, EnterpriseAiQuota $ai): int
    {
        $value = (string) $this->argument('customer');
        $customer = ctype_digit($value)
            ? EnterpriseCustomer::query()->find((int) $value)
            : EnterpriseCustomer::query()->where('slug', strtolower(trim($value)))->first();
        if ($customer === null) {
            $this->error("No enterprise customer [{$value}].");

            return self::FAILURE;
        }

        $recent = trim((string) $this->option('recent'));
        if (! ctype_digit($recent) || (int) $recent > self::MAX_RECENT) {
            $this->error('--recent takes a whole number from 0 to ' . self::MAX_RECENT . '.');

            return self::FAILURE;
        }

        $contract = $this->contract($customer, $contracts);
        if ($contract === null) {
            return self::FAILURE;
        }

        $allPeriods = (bool) $this->option('all-periods');
        [$periodStart] = $contract->periodFor();

        $this->describe($customer, $contract, $contracts, $ai);

        $counters = EnterpriseUsageCounter::query()
            ->where('enterprise_contract_id', $contract->id)
            ->when(! $allPeriods, fn ($query) => $query->where('period_start', $periodStart))
            ->orderBy('period_start')
            ->orderBy('metric')
            ->get();

        $mismatches = $this->pools($contract, $counters, $periodStart, $allPeriods);
        $this->operations($contract, $periodStart, $allPeriods);
        $this->recent($contract, $periodStart, $allPeriods, (int) $recent);

        if ($mismatches > 0) {
            $this->error("{$mismatches} contract year(s) disagree with the ledger or the grants. Find the cause before correcting a counter by hand.");

            return self::FAILURE;
        }

        $this->info('The counters agree with the ledger and the grants.');

        return self::SUCCESS;
    }

    private function contract(EnterpriseCustomer $customer, EnterpriseContracts $contracts): ?EnterpriseContract
    {
        $id = trim((string) $this->option('contract'));
        if ($id === '') {
            $contract = $contracts->currentContractForCustomer($customer);
            if ($contract === null) {
                $this->error("{$customer->name} has no contract.");
            }

            return $contract;
        }

        $contract = ctype_digit($id) ? $customer->contracts()->whereKey((int) $id)->first() : null;
        if ($contract === null) {
            $this->error("{$customer->name} has no contract [{$id}].");
        }

        return $contract;
    }

    private function describe(EnterpriseCustomer $customer, EnterpriseContract $contract, EnterpriseContracts $contracts, EnterpriseAiQuota $ai): void
    {
        [$start, $end] = $contract->periodFor();
        $current = $contracts->currentContractForCustomer($customer)?->is($contract) ?? false;

        $this->info(sprintf(
            '%s (%s): contract #%d%s%s',
            $customer->name,
            $customer->slug,
            $contract->id,
            $contract->quote_number ? ', quote ' . $contract->quote_number : '',
            $current ? ', the current contract' : '',
        ));
        $this->line(sprintf(
            'Phase %s · term %s · this year %s',
            $contract->phase(),
            $contract->starts_at && $contract->ends_at ? self::span($contract->starts_at, $contract->ends_at) : 'not set',
            self::span($start, $end),
        ));

        if ($contract->aiPausedManually()) {
            $aiState = 'paused by staff since ' . self::local($contract->ai_paused_at);
        } else {
            $aiState = $ai->paused($contract) ? 'paused, the pool is used up' : 'answering';
        }
        $this->line(sprintf(
            'Pools %s · AI %s · overage policy %s',
            match (true) {
                $contracts->poolIsOpen($contract) => 'open',
                $contract->phase() === EnterpriseContract::PHASE_DRAFT => 'not open until activation',
                default => 'closed (history)',
            },
            $aiState,
            $contract->ai_overage_policy,
        ));
        $this->newLine();
    }

    /**
     * One row per pool and contract year, with what the ledger and grants
     * say it should hold. Returns how many years disagree.
     *
     * @param  Collection<int, EnterpriseUsageCounter>  $counters
     */
    private function pools(EnterpriseContract $contract, Collection $counters, CarbonImmutable $periodStart, bool $allPeriods): int
    {
        $rows = [];
        $mismatches = 0;

        foreach (EnterpriseContract::POOLED_METRICS as $metric) {
            $quota = $contract->quota($metric);
            $own = $counters->where('metric', $metric);

            if ($own->isEmpty()) {
                $ledger = $this->ledgerUnits($contract, $metric, $allPeriods ? null : $periodStart);
                $grants = $this->grantUnits($contract, $metric, $allPeriods ? null : $periodStart);
                $problems = [];
                if ($ledger['charged'] !== 0 || $ledger['refunded'] !== 0) {
                    $problems[] = "no counter, but the ledger has {$ledger['charged']} charged";
                }
                if ($grants !== 0) {
                    $problems[] = "no counter, but grants add {$grants}";
                }
                $mismatches += $problems === [] ? 0 : 1;
                $rows[] = [
                    $metric,
                    $allPeriods ? '-' : self::span(...$contract->periodFor()),
                    $quota === null ? 'unlimited' : $quota,
                    0, $quota ?? '-', 0, $quota ?? '-', $quota === null ? '-' : '0%',
                    $ledger['charged'], $ledger['refunded'],
                    $problems === [] ? 'no use yet' : 'MISMATCH: ' . implode('; ', $problems),
                ];

                continue;
            }

            foreach ($own as $counter) {
                $ledger = $this->ledgerUnits($contract, $metric, null, $counter->id);
                $grants = $this->grantUnits($contract, $metric, $counter->period_start);
                $problems = [];
                if ((int) $counter->used !== $ledger['charged']) {
                    $problems[] = "used {$counter->used}, ledger {$ledger['charged']}";
                }
                if ((int) $counter->granted !== $grants) {
                    $problems[] = "granted {$counter->granted}, grants {$grants}";
                }
                if ((int) $counter->quota !== (int) ($quota ?? 0)) {
                    $problems[] = "quota {$counter->quota}, contract " . ($quota ?? 'unlimited');
                }
                $mismatches += $problems === [] ? 0 : 1;

                $limit = $quota === null ? null : $counter->limit();
                $rows[] = [
                    $metric,
                    self::span($counter->period_start, $counter->period_end),
                    $quota === null ? 'unlimited' : $counter->quota,
                    $counter->granted,
                    $limit ?? '-',
                    $counter->used,
                    $limit === null ? '-' : max(0, $limit - (int) $counter->used),
                    $limit === null ? '-' : EnterpriseQuota::percent((int) $counter->used, $limit) . '%',
                    $ledger['charged'],
                    $ledger['refunded'],
                    $problems === [] ? 'ok' : 'MISMATCH: ' . implode('; ', $problems),
                ];
            }
        }

        $this->table(['Pool', 'Year', 'Quota', 'Granted', 'Limit', 'Used', 'Left', 'Used %', 'Ledger charged', 'Refunded', 'Check'], $rows);

        return $mismatches;
    }

    private function operations(EnterpriseContract $contract, CarbonImmutable $periodStart, bool $allPeriods): void
    {
        $rows = EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->when(! $allPeriods, fn ($query) => $query->where('period_start', $periodStart))
            ->selectRaw('metric, operation, status, COUNT(*) as entries, SUM(units) as units')
            ->groupBy('metric', 'operation', 'status')
            ->get();

        $this->newLine();
        if ($rows->isEmpty()) {
            $this->line('No charges yet.');

            return;
        }

        $table = [];
        foreach ($rows as $row) {
            $key = $row->metric . "\0" . $row->operation;
            $table[$key] ??= [$row->metric, $row->operation, 0, 0, 0, 0];
            $charged = $row->status === EnterpriseUsageLedgerEntry::STATUS_CHARGED;
            $table[$key][$charged ? 2 : 4] += (int) $row->entries;
            $table[$key][$charged ? 3 : 5] += (int) $row->units;
        }
        ksort($table);

        $this->table(['Pool', 'Operation', 'Charges', 'Units', 'Refunds', 'Units refunded'], array_values($table));
    }

    private function recent(EnterpriseContract $contract, CarbonImmutable $periodStart, bool $allPeriods, int $limit): void
    {
        if ($limit === 0) {
            return;
        }

        $entries = EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->when(! $allPeriods, fn ($query) => $query->where('period_start', $periodStart))
            ->with('user:id,email')
            ->orderByDesc('id')
            ->limit($limit)
            ->get();

        if ($entries->isEmpty()) {
            return;
        }

        $this->newLine();
        $this->line("The latest {$entries->count()} ledger rows (Israel time):");
        $this->table(
            ['Id', 'When', 'Pool', 'Operation', 'Units', 'Status', 'Workspace', 'User', 'Key'],
            $entries->map(fn (EnterpriseUsageLedgerEntry $entry) => [
                $entry->id,
                self::local($entry->created_at),
                $entry->metric,
                $entry->operation,
                $entry->units,
                $entry->status === EnterpriseUsageLedgerEntry::STATUS_REFUNDED
                    ? 'refunded' . ($entry->refund_reason ? " ({$entry->refund_reason})" : '')
                    : $entry->status,
                $entry->workspace_id ?? '-',
                $entry->user?->email ?? ($entry->user_id ?? '-'),
                $entry->idempotency_key,
            ])->all(),
        );
    }

    /** @return array{charged: int, refunded: int} */
    private function ledgerUnits(EnterpriseContract $contract, string $metric, ?CarbonInterface $periodStart, ?int $counterId = null): array
    {
        $sums = EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric)
            ->when($counterId !== null, fn ($query) => $query->where('enterprise_usage_counter_id', $counterId))
            ->when($periodStart !== null, fn ($query) => $query->where('period_start', $periodStart))
            ->selectRaw('status, SUM(units) as units')
            ->groupBy('status')
            ->pluck('units', 'status');

        return [
            'charged' => (int) ($sums[EnterpriseUsageLedgerEntry::STATUS_CHARGED] ?? 0),
            'refunded' => (int) ($sums[EnterpriseUsageLedgerEntry::STATUS_REFUNDED] ?? 0),
        ];
    }

    private function grantUnits(EnterpriseContract $contract, string $metric, ?CarbonInterface $periodStart): int
    {
        return (int) EnterpriseQuotaGrant::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric)
            ->when($periodStart !== null, fn ($query) => $query->where('period_start', $periodStart))
            ->sum('units');
    }

    /**
     * A contract period as its first and last days. Periods are cut at UTC
     * midnight and end exclusively, so the last day is the day before the end.
     */
    private static function span(CarbonInterface $start, CarbonInterface $end): string
    {
        return CarbonImmutable::instance($start)->utc()->toDateString()
            . ' to ' . CarbonImmutable::instance($end)->utc()->subDay()->toDateString();
    }

    private static function local(?CarbonInterface $at): string
    {
        return $at === null ? '-' : CarbonImmutable::instance($at)->setTimezone(EnterpriseAlerts::timezone())->format('Y-m-d H:i');
    }
}
