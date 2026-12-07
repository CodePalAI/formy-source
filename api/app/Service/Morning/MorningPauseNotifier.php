<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningDocumentIssuance;
use App\Models\Workspace;
use App\Notifications\Morning\MorningPausedNotification;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;

/**
 * Tells workspace admins, once, that Morning has stopped issuing.
 *
 * "Once" is the entire point. The pause is discovered per submission, so a
 * form receiving a hundred entries after a downgrade would otherwise send a
 * hundred identical emails. The marker is cleared the moment Morning issues
 * successfully again, so a later downgrade is a new episode and does notify.
 */
class MorningPauseNotifier
{
    private const TTL_DAYS = 60;

    public function notifyOnce(Workspace $workspace): void
    {
        $key = $this->key($workspace);

        // add() is atomic, so two workers processing two submissions in the
        // same second cannot both decide they are the first.
        if (!Cache::add($key, now()->toIso8601String(), now()->addDays(self::TTL_DAYS))) {
            return;
        }

        app(MorningTelemetry::class)->record(MorningTelemetry::PLAN_PAUSED, [
            'workspace_id' => $workspace->id,
        ]);

        $admins = $workspace->owners()->get();

        if ($admins->isEmpty()) {
            return;
        }

        Notification::send($admins, new MorningPausedNotification(
            $workspace,
            MorningDocumentIssuance::query()
                ->where('workspace_id', $workspace->id)
                ->where('state', MorningDocumentIssuance::STATE_SKIPPED_PLAN)
                ->count(),
        ));
    }

    /**
     * Called after a successful issuance: entitlement is clearly back, so the
     * next downgrade should be announced again.
     */
    public function clear(Workspace $workspace): void
    {
        Cache::forget($this->key($workspace));
    }

    private function key(Workspace $workspace): string
    {
        return 'morning:paused-notified:' . $workspace->id;
    }
}
