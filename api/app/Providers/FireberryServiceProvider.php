<?php

namespace App\Providers;

use App\Listeners\Fireberry\HandleFillLinkCompleted;
use App\Models\CashCow\CashCowStore;
use App\Models\Morning\MorningConnection;
use App\Service\Forms\FillLinks\FillLinkCompleted;
use App\Service\Partners\Connections\PartnerConnectionSync;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;

/**
 * Formy for Fireberry's wiring: what happens when a fill link sent from a
 * Fireberry card is answered. See docs/fireberry-integration-runbook.md.
 */
class FireberryServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        Event::listen(FillLinkCompleted::class, HandleFillLinkCompleted::class);

        // CashCow and Morning appear in /admin as partner connections too.
        // Best effort, and only once their own write has committed: never
        // inside their transactions (a failed mirror query there would abort
        // a Postgres transaction that holds their locks), and never for a
        // write that was rolled back.
        $mirror = static function (callable $sync): void {
            DB::afterCommit(static function () use ($sync): void {
                try {
                    $sync();
                } catch (\Throwable $exception) {
                    report($exception);
                }
            });
        };
        CashCowStore::saved(fn (CashCowStore $store) => $mirror(fn () => PartnerConnectionSync::cashcow($store)));
        MorningConnection::saved(fn (MorningConnection $connection) => $mirror(fn () => PartnerConnectionSync::morning($connection)));
        MorningConnection::deleted(fn (MorningConnection $connection) => $mirror(fn () => PartnerConnectionSync::morning($connection)));
    }
}
