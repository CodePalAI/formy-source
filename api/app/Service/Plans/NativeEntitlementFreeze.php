<?php

namespace App\Service\Plans;

use Carbon\CarbonImmutable;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use RuntimeException;
use stdClass;

/**
 * The entitlement write freeze: what a re-seal holds instead of draining the
 * writers. While it holds, NativeEntitlementChanges refuses every write that
 * would change a billing or entitlement fact (customers, subscriptions and
 * their items, licenses, account feature flags, enterprise contract links),
 * the billing routes, Paddle and AppSumo webhooks answer a retryable 503, and
 * the jobs and scheduled tasks that write those facts wait. Forms,
 * submissions, sign-in and every read keep working.
 *
 * It lives on the sealed state row itself, so taking or extending it needs
 * the row's FOR UPDATE lock: it waits for every gateway transaction already
 * holding the row (FOR SHARE or FOR UPDATE) to finish, and once it is taken
 * every later one sees it. That is what lets `native-entitlements:advance
 * --under-freeze` re-seal with the API, queue and scheduler still running.
 *
 * A billing write can also start something outside the database first, such
 * as a Paddle call, before it reaches the gateway. The billing routes, the
 * deferred jobs and the Paddle and AppSumo webhooks therefore run inside the
 * writer fence (whileWritable()): a shared Postgres advisory lock held for the
 * whole request or job, which taking the freeze waits out with the exclusive
 * one. So no billing route, job or webhook that started before the freeze is
 * still running once it is taken. (A Paddle call that timed out can still land
 * at Paddle later, as it can at any time; Paddle reports it by webhook, which
 * waits for the freeze to lift like any other, so the sealed facts stay put.)
 *
 * It always ends by itself at `writes_frozen_until`, so a deploy that dies
 * cannot freeze billing for good. Lifting it is idempotent.
 */
final class NativeEntitlementFreeze
{
    public const HOLDER_PATTERN = '/\A[A-Za-z0-9][A-Za-z0-9:._\/-]{0,119}\z/';

    public const MAX_MINUTES = 120;

    private const LOCK_TIMEOUT = '60s';

    /** The writer fence's advisory lock key: "formy:native-entitlement-writers". */
    public const WRITER_FENCE = 7_302_418_660_311_904_521;

    /**
     * The fence is held on a connection of its own, a copy of the default
     * one: nothing the write does can leave that session in a failed
     * transaction that keeps the lock from being released.
     */
    private const FENCE_CONNECTION = 'native_entitlement_writer_fence';

    /** The instant a freeze on this state row ends, or null when none holds. */
    public static function untilIn(?stdClass $state): ?CarbonImmutable
    {
        $until = $state?->writes_frozen_until ?? null;
        if ($until === null || $until === '') {
            return null;
        }
        $until = CarbonImmutable::parse($until);

        return $until->isFuture() ? $until : null;
    }

    /** Who holds the freeze on this state row, or null when none does. */
    public static function holderIn(?stdClass $state): ?string
    {
        return self::untilIn($state) === null ? null : ($state->writes_frozen_by ?? null);
    }

    /** The freeze as the row says now, without locking: for edge checks. */
    public function current(): ?stdClass
    {
        $state = $this->row(lock: false);
        $until = self::untilIn($state);

        return $until === null ? null : (object) ['until' => $until, 'holder' => $state->writes_frozen_by ?? null];
    }

    public function active(): bool
    {
        return $this->current() !== null;
    }

    /** Refuse up front, before a billing write starts anything it cannot undo. */
    public function assertWritable(): void
    {
        if (($freeze = $this->current()) !== null) {
            throw new EntitlementWritesFrozen($freeze->until);
        }
    }

    /**
     * Run a billing write inside the writer fence: refused if the freeze holds
     * or is being taken, and otherwise holding the fence until $run returns, so
     * a freeze taken meanwhile waits for it, Paddle call and all. Without
     * Postgres (the SQLite tests) it is the plain check.
     *
     * @template T
     *
     * @param  \Closure(): T  $run
     * @return T
     */
    public function whileWritable(\Closure $run): mixed
    {
        if (! $this->fenced()) {
            $this->assertWritable();

            return $run();
        }
        $fence = $this->fenceConnection();
        // Never waits: it fails while a freeze holds the fence or waits for it,
        // and a freeze is then a moment away, so the write is refused.
        if (! (bool) $fence->scalar('select pg_try_advisory_lock_shared(?)', [self::WRITER_FENCE], false)) {
            throw new EntitlementWritesFrozen(CarbonImmutable::now()->addMinute());
        }
        try {
            $this->assertWritable();

            return $run();
        } finally {
            try {
                $fence->scalar('select pg_advisory_unlock_shared(?)', [self::WRITER_FENCE], false);
            } catch (\Throwable) {
                // Never mask $run's own error. A queue worker keeps its
                // connections between jobs, so a lock left behind would hold
                // every later freeze off; dropping the session drops it.
                $fence->disconnect();
            }
        }
    }

    /**
     * Take the freeze for $holder, or extend the one it already holds, until
     * $minutes from now. Returns once every gateway transaction and every
     * fenced billing write that started before it has finished. Refuses a
     * freeze another holder still holds, and with $extendOnly one $holder does
     * not hold any more (it lapsed or was lifted), so a gap is never papered over.
     */
    public function freeze(string $holder, int $minutes, bool $extendOnly = false): CarbonImmutable
    {
        $this->assertHolder($holder);
        if ($minutes < 1 || $minutes > self::MAX_MINUTES) {
            throw new InvalidArgumentException('A freeze lasts 1 to '.self::MAX_MINUTES.' minutes.');
        }

        return DB::transaction(function () use ($holder, $minutes, $extendOnly): CarbonImmutable {
            $this->fenceOutWriters();
            $state = $this->row(lock: true);
            $heldBy = self::holderIn($state);
            if ($heldBy !== null && $heldBy !== $holder) {
                throw new RuntimeException("Entitlement writes are already frozen by {$heldBy} until "
                    .self::untilIn($state)->toIso8601String().'.');
            }
            if ($extendOnly && $heldBy !== $holder) {
                throw new RuntimeException("{$holder} no longer holds the entitlement write freeze: it lapsed or "
                    .'was lifted, so billing writes may have run since. Nothing was extended.');
            }
            $until = CarbonImmutable::now()->addMinutes($minutes)->startOfSecond();
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'writes_frozen_until' => $until,
                'writes_frozen_by' => $holder,
                'updated_at' => now(),
            ]);

            return $until;
        });
    }

    /**
     * Lift the freeze $holder holds (or, with $force, any freeze). Returns
     * 'lifted', 'none' when nothing was frozen, or 'other' when another
     * holder's freeze was left alone.
     */
    public function lift(string $holder, bool $force = false): string
    {
        $this->assertHolder($holder);

        return DB::transaction(function () use ($holder, $force): string {
            $state = $this->row(lock: true);
            $heldBy = self::holderIn($state);
            if ($heldBy !== null && $heldBy !== $holder && ! $force) {
                return 'other';
            }
            if (($state->writes_frozen_until ?? null) === null && ($state->writes_frozen_by ?? null) === null) {
                return 'none';
            }
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'writes_frozen_until' => null,
                'writes_frozen_by' => null,
                'updated_at' => now(),
            ]);

            return $heldBy === null ? 'none' : 'lifted';
        });
    }

    private function fenced(): bool
    {
        return DB::connection()->getDriverName() === 'pgsql';
    }

    private function fenceConnection(): Connection
    {
        $default = config('database.default');
        config(['database.connections.'.self::FENCE_CONNECTION => config("database.connections.{$default}")]);

        return DB::connection(self::FENCE_CONNECTION);
    }

    /**
     * Wait, inside the freeze's transaction, for every fenced billing write in
     * flight to finish; the lock goes with the commit, after the freeze is
     * written, so every fenced write after it sees the freeze.
     */
    private function fenceOutWriters(): void
    {
        if (! $this->fenced()) {
            return;
        }
        DB::statement("SET LOCAL lock_timeout = '".self::LOCK_TIMEOUT."'");
        DB::statement('select pg_advisory_xact_lock(?)', [self::WRITER_FENCE]);
    }

    private function assertHolder(string $holder): void
    {
        if (! preg_match(self::HOLDER_PATTERN, $holder)) {
            throw new InvalidArgumentException('A freeze holder is 1 to 120 letters, digits and : . _ / -.');
        }
    }

    /**
     * The state row, without asserting its shape: lifting has to work whatever
     * the row holds, and the gateways assert it themselves.
     */
    private function row(bool $lock): ?stdClass
    {
        $query = DB::table('native_entitlement_policy_state')->where('id', 1);
        if ($lock) {
            if (DB::connection()->getDriverName() === 'pgsql') {
                DB::statement("SET LOCAL lock_timeout = '".self::LOCK_TIMEOUT."'");
            }
            $query->lockForUpdate();
        }

        return $query->first();
    }
}
