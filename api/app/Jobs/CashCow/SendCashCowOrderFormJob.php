<?php

namespace App\Jobs\CashCow;

use App\Models\CashCow\CashCowOrderDispatch;
use App\Service\CashCow\CashCowDispatcher;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/**
 * Sends one CashCow order's customer their form. The dispatch row is claimed
 * atomically inside, so a duplicate job is a no-op.
 */
class SendCashCowOrderFormJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    /** One try: a send that may have reached someone is never retried blindly. */
    public int $tries = 1;

    public int $timeout = 120;

    public function __construct(public readonly int $dispatchId) {}

    public function handle(): void
    {
        $outcome = CashCowDispatcher::make()->run($this->dispatchId);

        if ($outcome !== CashCowDispatcher::OUTCOME_RETRY) {
            return;
        }

        // Nothing went out: CashCow did not answer, or the hourly invitation
        // cap was reached. Try again later, a little later each time.
        $attempts = (int) CashCowOrderDispatch::query()->whereKey($this->dispatchId)->value('attempts');

        self::dispatch($this->dispatchId)->delay(now()->addMinutes(min(60, 2 ** max(1, $attempts))));
    }
}
