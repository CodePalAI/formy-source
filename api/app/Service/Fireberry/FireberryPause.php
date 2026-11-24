<?php

namespace App\Service\Fireberry;

use App\Enums\SettingsKey;
use App\Jobs\Fireberry\FireberryWriteBackJob;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Setting;
use App\Models\User;
use ArrayObject;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

/**
 * The runtime stop for Formy for Fireberry. A `fireberry_paused` setting,
 * read by {@see FireberryAvailability::enabled()} beside
 * `FIREBERRY_INTEGRATION_ENABLED`, so every gate that switch closes closes
 * the same way: bootstrap and connect answer "unavailable", sessions are
 * refused, background write-back is deferred. Switching it takes a one-off
 * `php artisan fireberry:pause --on` (minutes) instead of a deploy, and it is
 * not an input of the native entitlement fingerprint, so it never needs a
 * re-seal.
 *
 * Read through a per-request (and per-job) memo and a short cache, so it
 * reaches every server within {@see self::CACHE_SECONDS}. An unreadable
 * switch counts as paused: Fireberry fails closed. Nothing outside Fireberry
 * asks it, so ordinary submissions and fill-link opens never depend on it.
 */
final class FireberryPause
{
    public const CACHE_KEY = 'fireberry:paused';

    public const CACHE_SECONDS = 30;

    private const MEMO = 'fireberry.pause.memo';

    public static function active(): bool
    {
        $memo = self::memo();
        if (isset($memo['paused'])) {
            return $memo['paused'];
        }

        try {
            $state = Cache::remember(self::CACHE_KEY, self::CACHE_SECONDS, fn (): array => self::stored());
            $paused = ($state['paused'] ?? false) === true;
        } catch (Throwable $exception) {
            report($exception);
            $paused = true;
        }

        $memo['paused'] = $paused;

        return $paused;
    }

    /**
     * The stored switch, read from the database, uncached.
     *
     * @return array{paused: bool, by?: string, at?: string, note?: string}
     */
    public static function stored(): array
    {
        $value = Setting::get(SettingsKey::FIREBERRY_PAUSED);

        return is_array($value) ? ['paused' => ($value['paused'] ?? false) === true] + $value : ['paused' => false];
    }

    /**
     * Pause or resume Fireberry. Resuming also hands every open return back to
     * background write-back, so none waits on jobs that ran out of retries
     * while it was paused.
     *
     * `$audit` records the switch before it is applied and returns whether it
     * did. The record and the switch commit together, in one transaction: a
     * switch that could not be recorded is not made, and a record is never
     * left behind for a switch that failed.
     *
     * @param  (callable(array<string, mixed>, array<string, mixed>): bool)|null  $audit  given the state before and after
     * @return array{before: array<string, mixed>, after: array<string, mixed>, redispatched: int}
     *
     * @throws RuntimeException when the audit could not be recorded
     */
    public static function switch(bool $paused, User $by, string $note, ?callable $audit = null): array
    {
        $before = self::stored();
        $after = ['paused' => $paused, 'by' => $by->email, 'at' => now()->toIso8601String(), 'note' => $note];

        DB::transaction(function () use ($audit, $before, $after): void {
            if ($audit !== null && $audit($before, $after) !== true) {
                throw new RuntimeException('The switch could not be audited, so it was not applied.');
            }

            Setting::set(SettingsKey::FIREBERRY_PAUSED, $after);
        });

        Cache::forget(self::CACHE_KEY);
        self::memo()->exchangeArray([]);

        return ['before' => $before, 'after' => $after, 'redispatched' => $paused ? 0 : self::redispatchOpenReturns()];
    }

    /**
     * Every return background write-back should pick up, expired claims
     * included. Nothing while the deployment switch is off: the jobs could
     * only wait. The runbook has `--off` run again once it is back on.
     */
    private static function redispatchOpenReturns(): int
    {
        if (! (bool) config('fireberry.enabled', false)) {
            return 0;
        }

        $count = 0;
        FireberryReturn::query()
            ->awaitingWriteBack()
            ->orderBy('id')
            ->pluck('id')
            ->each(function ($id) use (&$count): void {
                FireberryWriteBackJob::dispatch((int) $id);
                $count++;
            });

        return $count;
    }

    /**
     * This request's (or job's) memo: a scoped binding, which the queue
     * worker forgets between jobs, so a long-lived worker re-reads the switch.
     */
    private static function memo(): ArrayObject
    {
        app()->scopedIf(self::MEMO, fn () => new ArrayObject());

        return app()->make(self::MEMO);
    }
}
