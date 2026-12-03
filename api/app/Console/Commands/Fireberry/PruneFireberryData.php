<?php

namespace App\Console\Commands\Fireberry;

use App\Models\Fireberry\FireberryConnectAttempt;
use App\Models\Fireberry\FireberryHandoff;
use App\Models\Fireberry\FireberryRefreshToken;
use App\Models\Forms\FillLink;
use Illuminate\Console\Command;

/**
 * Keeps only what is still needed.
 *
 *  - A fill link's opening values are a copy of CRM data made for one
 *    person; they are purged once the link is answered, expired or
 *    cancelled and the retention window has passed. The link itself, its
 *    status and the answers stay.
 *  - Sign-in attempts, spent refresh tokens and handoffs are deleted once
 *    they can no longer be used.
 */
class PruneFireberryData extends Command
{
    protected $signature = 'fireberry:prune';

    protected $description = 'Purge spent Fireberry fill-link values and sign-in material';

    public function handle(): int
    {
        $retention = max(1, (int) config('fireberry.fill_links.prefill_retention_days', 30));

        FillLink::query()->where('status', '!=', FillLink::STATUS_EXPIRED)
            ->whereIn('status', [FillLink::STATUS_CREATED, FillLink::STATUS_SENT, FillLink::STATUS_OPENED])
            ->where('expires_at', '<', now())
            ->update(['status' => FillLink::STATUS_EXPIRED]);

        $purged = FillLink::query()->whereNull('prefill_purged_at')
            ->whereIn('status', [FillLink::STATUS_COMPLETED, FillLink::STATUS_EXPIRED, FillLink::STATUS_CANCELLED])
            ->where('updated_at', '<', now()->subDays($retention))
            ->update(['prefill' => null, 'recipient_phone' => null, 'prefill_purged_at' => now()]);

        $attempts = FireberryConnectAttempt::query()->where('expires_at', '<', now()->subDays(7))->delete();
        $tokens = FireberryRefreshToken::query()->where(function ($query) {
            $query->where('expires_at', '<', now())->orWhere('revoked_at', '<', now()->subDays(7))
                ->orWhere('rotated_at', '<', now()->subDays(7));
        })->delete();
        $handoffs = FireberryHandoff::query()->where('expires_at', '<', now()->subDay())->delete();

        $this->line("{$purged} fill-link value set(s) purged, {$attempts} attempt(s), {$tokens} token(s), {$handoffs} handoff(s) deleted");

        return self::SUCCESS;
    }
}
