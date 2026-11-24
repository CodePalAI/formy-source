<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowStore;
use App\Notifications\CashCow\CashCowAccessLostNotification;
use App\Notifications\CashCow\CashCowAutomationPausedNotification;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Throwable;

/**
 * The two ways after-purchase sends stop on their own, and who hears about it.
 *
 * A rule pauses itself when sending would go wrong — its form was unpublished
 * or deleted, a sign rule's document changed since the merchant reviewed it, a
 * mapped field disappeared, or the plan no longer includes Bulk Send — rather
 * than sending something broken or failing quietly order after order. A store
 * loses access when CashCow refuses its token. Either way the workspace admins
 * get one email a day at most, and the settings page says what to do.
 */
final class CashCowAutomationGuard
{
    public static function make(): self
    {
        return new self();
    }

    public function pause(CashCowAutomation $automation, string $reason): void
    {
        if (! $automation->isActive()) {
            return;
        }

        $automation->forceFill([
            'status' => CashCowAutomation::STATUS_PAUSED,
            'pause_reason' => $reason,
            'paused_at' => now(),
        ])->save();

        Log::warning('cashcow.automation.paused', [
            'automation_id' => $automation->id,
            'store_id' => $automation->cashcow_store_id,
            'reason' => $reason,
        ]);

        $store = $automation->store()->with('workspace')->first();

        if ($store?->workspace === null || ! Cache::add('cashcow:paused-mail:'.$automation->id.':'.$reason, 1, now()->addDay())) {
            return;
        }

        try {
            Notification::send(
                $store->workspace->owners()->get(),
                new CashCowAutomationPausedNotification($automation, $store, $reason),
            );
        } catch (Throwable $exception) {
            report($exception);
        }
    }

    public function accessLost(CashCowStore $store): void
    {
        if ($store->status === CashCowStore::STATUS_ACCESS_LOST) {
            return;
        }

        $store->forceFill([
            'status' => CashCowStore::STATUS_ACCESS_LOST,
            'access_lost_at' => now(),
        ])->save();

        Log::warning('cashcow.store.access_lost', ['store_id' => $store->id]);

        $store->loadMissing('workspace');

        if ($store->workspace === null || ! Cache::add('cashcow:access-lost-mail:'.$store->id, 1, now()->addDay())) {
            return;
        }

        try {
            Notification::send($store->workspace->owners()->get(), new CashCowAccessLostNotification($store));
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
