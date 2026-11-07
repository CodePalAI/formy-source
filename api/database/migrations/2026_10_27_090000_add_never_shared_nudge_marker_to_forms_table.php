<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Not one transaction, so no lock is held on `forms` beyond each statement: the
 * column add gives up after five seconds instead of queueing every request
 * behind a long transaction, and the index is built concurrently. The index
 * is partial: the sweep only ever reads a window of published forms, and
 * most forms were never published. Idempotent, so a failed run can be retried.
 *
 * The reminder is for forms published from now on. Forms published before
 * this migration, inside the sweep's look-back window (with a margin), are
 * claimed here, so promoting the journey later never mails about them.
 */
return new class () extends Migration {
    public $withinTransaction = false;

    private const INDEX = 'forms_publication_observed_at_index';

    // The sweep looks back three days; one more is margin.
    private const PRE_DEPLOY_WINDOW_DAYS = 4;

    public function up(): void
    {
        $pgsql = DB::getDriverName() === 'pgsql';

        if (!Schema::hasColumn('forms', 'never_shared_nudge_checked_at')) {
            if ($pgsql) {
                DB::statement("SET lock_timeout = '5s'");
            }
            try {
                Schema::table('forms', function (Blueprint $table) {
                    // Claimed once per form, ever, by formy:send-form-never-shared-nudges.
                    $table->timestamp('never_shared_nudge_checked_at')->nullable();
                });
            } finally {
                if ($pgsql) {
                    DB::statement('RESET lock_timeout');
                }
            }
        }

        if ($pgsql) {
            // A concurrent build that failed leaves an invalid index behind.
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS ' . self::INDEX);
            DB::statement('CREATE INDEX CONCURRENTLY ' . self::INDEX
                . ' ON forms (publication_observed_at) WHERE publication_observed_at IS NOT NULL');
        } elseif (!Schema::hasIndex('forms', self::INDEX)) {
            Schema::table('forms', function (Blueprint $table) {
                $table->index('publication_observed_at', self::INDEX);
            });
        }

        DB::table('forms')
            ->whereNull('never_shared_nudge_checked_at')
            ->where('publication_observed_at', '>=', now()->subDays(self::PRE_DEPLOY_WINDOW_DAYS))
            ->update(['never_shared_nudge_checked_at' => now()]);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS ' . self::INDEX);
        } elseif (Schema::hasIndex('forms', self::INDEX)) {
            Schema::table('forms', function (Blueprint $table) {
                $table->dropIndex(self::INDEX);
            });
        }
        if (Schema::hasColumn('forms', 'never_shared_nudge_checked_at')) {
            Schema::table('forms', function (Blueprint $table) {
                $table->dropColumn('never_shared_nudge_checked_at');
            });
        }
    }
};
