<?php

namespace App\Console\Commands\Sheets;

use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsDeliverySuspension;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * The support-facing answer to "is my spreadsheet up to date?".
 *
 * Support needs to answer that without a database console and without ever
 * seeing an amount, a supplier name or a budget code — which is exactly what
 * the delivery payload holds. So this reports counts, states and error codes
 * only. An operator who needs the answers themselves has the response in the
 * app, where the workspace's own access rules apply.
 *
 * Scoping is by identifier rather than by search, for the same reason: a
 * command that takes a customer's email or a form title invites someone to
 * paste one into a shared terminal.
 */
class SheetsDeliveryStatusCommand extends Command
{
    protected $signature = 'sheets:delivery-status
        {--workspace= : Limit to one workspace id}
        {--integration= : Limit to one form integration id}
        {--days=7 : How far back to look}
        {--stuck : List the individual deliveries a human has to act on}';

    protected $description = 'Report item-row spreadsheet delivery health without exposing response data.';

    /**
     * States a human has to act on, in the order they matter.
     *
     * `uncertain` first because it is the only one where rows may already be
     * in someone's books.
     */
    private const ACTIONABLE = [
        SheetsSubmissionDelivery::STATE_UNCERTAIN,
        SheetsSubmissionDelivery::STATE_BLOCKED,
        SheetsSubmissionDelivery::STATE_FAILED_SAFE,
        SheetsSubmissionDelivery::STATE_PROCESSING,
        SheetsSubmissionDelivery::STATE_PENDING,
    ];

    public function handle(): int
    {
        $days = max(1, (int) $this->option('days'));
        $since = now()->subDays($days);

        if (SheetsDeliverySuspension::active()) {
            $this->warn('External delivery is suspended. Pending rows are being retained, not lost.');
        }

        $counts = $this->scoped()
            ->where('created_at', '>=', $since)
            ->select('state', DB::raw('count(*) as total'))
            ->groupBy('state')
            ->pluck('total', 'state');

        if ($counts->isEmpty()) {
            $this->info("No item-row deliveries in the last {$days} day(s).");

            return self::SUCCESS;
        }

        $this->line("Item-row spreadsheet deliveries, last {$days} day(s):");
        $this->table(
            ['State', 'Count'],
            $counts->map(fn ($total, $state) => [$state, $total])->values()->all(),
        );

        $this->reportCauses($since);

        if ($this->option('stuck')) {
            $this->reportStuck($since);
        }

        // A non-zero exit would make the scheduler treat a customer's revoked
        // Google token as a failed command. This reports; it does not judge.
        return self::SUCCESS;
    }

    private function reportCauses(mixed $since): void
    {
        $causes = $this->scoped()
            ->where('created_at', '>=', $since)
            ->whereIn('state', [
                SheetsSubmissionDelivery::STATE_UNCERTAIN,
                SheetsSubmissionDelivery::STATE_BLOCKED,
                SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            ])
            ->whereNotNull('error_code')
            ->select('error_code', DB::raw('count(*) as total'))
            ->groupBy('error_code')
            ->orderByDesc('total')
            ->get();

        if ($causes->isEmpty()) {
            return;
        }

        $this->newLine();
        $this->line('Causes:');
        $this->table(
            ['Error code', 'Count'],
            $causes->map(fn ($row) => [$row->error_code, $row->total])->all(),
        );
    }

    private function reportStuck(mixed $since): void
    {
        $rows = $this->scoped()
            ->where('created_at', '>=', $since)
            ->whereIn('state', self::ACTIONABLE)
            ->orderByRaw('created_at asc')
            ->limit(50)
            ->get();

        if ($rows->isEmpty()) {
            $this->newLine();
            $this->info('Nothing is waiting on a human.');

            return;
        }

        $this->newLine();
        $this->line('Deliveries waiting on a human (oldest first, max 50):');
        $this->table(
            ['Id', 'State', 'Integration', 'Reference', 'Expected', 'Confirmed', 'Cause', 'Age'],
            $rows->map(fn (SheetsSubmissionDelivery $row) => [
                $row->getKey(),
                $row->state,
                $row->form_integration_id,
                // The reference is derived from the response id, carries no
                // answer, and is the one string that lets an owner find the
                // rows in their own sheet.
                $row->response_ref,
                $row->expected_rows,
                $row->confirmed_rows,
                $row->error_code ?? '—',
                $row->created_at?->diffForHumans(),
            ])->all(),
        );
    }

    private function scoped(): mixed
    {
        $query = SheetsSubmissionDelivery::query();

        if ($workspace = $this->option('workspace')) {
            $query->where('workspace_id', (int) $workspace);
        }

        if ($integration = $this->option('integration')) {
            $query->where('form_integration_id', (int) $integration);
        }

        return $query;
    }
}
