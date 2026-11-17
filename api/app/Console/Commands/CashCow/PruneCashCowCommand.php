<?php

namespace App\Console\Commands\CashCow;

use App\Models\CashCow\CashCowLinkRequest;
use App\Models\CashCow\CashCowOrder;
use App\Models\CashCow\CashCowOrderDispatch;
use Illuminate\Console\Command;

/**
 * Forgets what the CashCow app no longer needs to remember.
 *
 * An order is kept only to send its form once. One that never matched a rule
 * is needed for as long as the poller can still see it (sixty days at most),
 * so it goes after ninety. One that did is the merchant's activity history and
 * stays thirteen months, then goes with its trail. What was actually sent lives
 * on in the workspace's own responses and Bulk Send records, under their own
 * rules. Finished link requests are kept a month for support questions.
 */
class PruneCashCowCommand extends Command
{
    protected $signature = 'cashcow:prune';

    protected $description = 'Delete old CashCow orders, their activity, and finished link requests';

    public const UNMATCHED_ORDER_DAYS = 90;

    public const MATCHED_ORDER_DAYS = 395;

    public const LINK_REQUEST_DAYS = 30;

    public function handle(): int
    {
        $unmatched = $this->forget(CashCowOrder::query()
            ->whereDoesntHave('dispatches')
            ->where('created_at', '<', now()->subDays(self::UNMATCHED_ORDER_DAYS)));

        $matched = $this->forget(CashCowOrder::query()
            ->where('created_at', '<', now()->subDays(self::MATCHED_ORDER_DAYS)));

        $links = CashCowLinkRequest::query()
            ->where('created_at', '<', now()->subDays(self::LINK_REQUEST_DAYS))
            ->where(fn ($query) => $query
                ->where('status', '!=', CashCowLinkRequest::STATUS_PENDING)
                ->orWhere('expires_at', '<', now()))
            ->delete();

        $this->info(sprintf('Deleted %d unmatched order(s), %d order(s) with activity, %d link request(s).', $unmatched, $matched, $links));

        return self::SUCCESS;
    }

    /**
     * Orders and their trail together, a batch at a time. The trail is deleted
     * explicitly rather than left to the foreign key, which not every database
     * Formy runs on enforces.
     */
    private function forget($orders): int
    {
        $deleted = 0;

        $orders->select('id')->chunkById(500, function ($batch) use (&$deleted) {
            $ids = $batch->pluck('id')->all();
            CashCowOrderDispatch::query()->whereIn('cashcow_order_id', $ids)->delete();
            $deleted += CashCowOrder::query()->whereKey($ids)->delete();
        });

        return $deleted;
    }
}
