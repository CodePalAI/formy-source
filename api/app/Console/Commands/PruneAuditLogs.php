<?php

namespace App\Console\Commands;

use App\Models\AdminAuditLog;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * Enforce per-category retention on the audit log.
 *
 * The categories differ by orders of magnitude in volume and in how long they
 * stay useful, so a single retention window would be wrong in both directions:
 * it would either throw away the admin trail — the record we produce when
 * someone asks what a moderator did months ago — or keep every page view
 * forever. Windows live in `config/audit.php`, where `null` means "keep".
 *
 * Deletion is chunked. A single `DELETE` over a quarter of page views locks
 * the table for as long as it takes, on the one table every other write in the
 * app is also trying to append to.
 */
class PruneAuditLogs extends Command
{
    protected $signature = 'audit:prune
                            {--chunk=2000 : Rows deleted per statement}
                            {--dry-run : Report what would be removed without deleting}';

    protected $description = 'Delete audit log rows past their category retention window';

    public function handle(): int
    {
        $chunk = max(100, (int) $this->option('chunk'));
        $dryRun = (bool) $this->option('dry-run');
        $total = 0;

        foreach ((array) config('audit.retention_days', []) as $category => $days) {
            if ($days === null || (int) $days <= 0) {
                $this->line("· {$category}: kept indefinitely");
                continue;
            }

            $cutoff = Carbon::now()->subDays((int) $days);
            $removed = $this->prune((string) $category, $cutoff, $chunk, $dryRun);
            $total += $removed;

            $this->line(sprintf(
                '· %s: %s %d row(s) older than %s',
                $category,
                $dryRun ? 'would remove' : 'removed',
                $removed,
                $cutoff->toDateString(),
            ));
        }

        $this->info(sprintf('%s %d audit row(s).', $dryRun ? 'Would prune' : 'Pruned', $total));

        return self::SUCCESS;
    }

    private function prune(string $category, Carbon $cutoff, int $chunk, bool $dryRun): int
    {
        $query = AdminAuditLog::query()
            ->where('category', $category)
            ->where('created_at', '<', $cutoff);

        if ($dryRun) {
            return (int) $query->count();
        }

        $removed = 0;
        do {
            // `limit` on a delete needs an ordered subquery on Postgres, so the
            // ids are selected first. That is also what keeps each statement's
            // lock footprint to the rows it actually touches.
            $ids = (clone $query)->orderBy('id')->limit($chunk)->pluck('id');
            if ($ids->isEmpty()) {
                break;
            }

            $removed += AdminAuditLog::query()->whereIn('id', $ids)->delete();
        } while ($ids->count() === $chunk);

        return $removed;
    }
}
