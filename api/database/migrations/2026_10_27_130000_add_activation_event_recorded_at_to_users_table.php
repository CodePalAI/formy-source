<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * When the account's activation conversion (Meta ActivatedAccount) was reported.
 *
 * Until now it fired on a user's first created form, whatever it was, so
 * everyone who already has a form (trashed included) has been reported and is
 * backfilled here: the conversion now claims this column once per user, and an
 * unbackfilled user would be reported a second time. That is why the backfill is
 * part of the migration and finishes before the new code serves traffic.
 *
 * Not one transaction: on Postgres a transactional migration would hold the
 * column add's ACCESS EXCLUSIVE lock on `users` until the backfill commits,
 * stalling every authenticated request. The column add gives up after five
 * seconds rather than queue behind a long transaction; the backfill reads the
 * first form per creator in one GROUP BY pass and writes `users` in short id
 * batches. Every step is idempotent, so a failed run can simply be retried.
 */
return new class () extends Migration {
    public $withinTransaction = false;

    private const BATCH = 1000;

    public function up(): void
    {
        if (!Schema::hasColumn('users', 'activation_event_recorded_at')) {
            $this->withLockTimeout(function () {
                Schema::table('users', function (Blueprint $table) {
                    $table->timestamp('activation_event_recorded_at')->nullable();
                });
            });
        }

        $startedAt = Carbon::now();
        $this->backfill(null);
        // Forms an old task created while the first pass ran (cheap: created_at is indexed).
        $this->backfill($startedAt->copy()->subMinutes(5));
    }

    public function down(): void
    {
        if (Schema::hasColumn('users', 'activation_event_recorded_at')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('activation_event_recorded_at');
            });
        }
    }

    private function backfill(?Carbon $createdSince): void
    {
        $firstForms = DB::table('forms')
            ->whereNotNull('creator_id')
            ->when($createdSince, fn ($query) => $query->where('created_at', '>=', $createdSince))
            ->selectRaw('creator_id, MIN(COALESCE(created_at, updated_at)) AS first_form_at')
            ->groupBy('creator_id')
            ->orderBy('creator_id')
            ->cursor();

        $batch = [];
        foreach ($firstForms as $row) {
            $batch[(int) $row->creator_id] = $row->first_form_at;
            if (count($batch) >= self::BATCH) {
                $this->writeBatch($batch);
                $batch = [];
            }
        }
        if ($batch !== []) {
            $this->writeBatch($batch);
        }
    }

    /** @param array<int, string|null> $firstFormAtByUser */
    private function writeBatch(array $firstFormAtByUser): void
    {
        $now = Carbon::now()->toDateTimeString();
        $cases = [];
        $bindings = [];
        foreach ($firstFormAtByUser as $userId => $firstFormAt) {
            $cases[] = 'WHEN ? THEN ?';
            $bindings[] = $userId;
            $bindings[] = $firstFormAt ?? $now;
        }
        $ids = array_keys($firstFormAtByUser);
        $cast = DB::getDriverName() === 'pgsql' ? '::timestamp' : '';

        DB::update(
            'UPDATE users SET activation_event_recorded_at = (CASE id ' . implode(' ', $cases) . " END){$cast}"
            . ' WHERE activation_event_recorded_at IS NULL AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')',
            [...$bindings, ...$ids],
        );
    }

    private function withLockTimeout(callable $statement): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            $statement();

            return;
        }

        DB::statement("SET lock_timeout = '5s'");
        try {
            $statement();
        } finally {
            DB::statement('RESET lock_timeout');
        }
    }
};
