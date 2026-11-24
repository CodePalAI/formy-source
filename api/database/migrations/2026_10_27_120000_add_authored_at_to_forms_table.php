<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Since 2026-10-06 the editor keeps a template, generated or demo form as a
 * private draft the moment it opens, before the author changes anything. Those
 * drafts were counted as built forms, so someone who only looked at a template
 * read as an activated account in the console.
 *
 * `auto_kept_at` marks such a draft while it is untouched; it is the only row
 * ever marked, so every unmarked form (including whatever an older release
 * creates while this one rolls out) counts as authored. Its first real edit or
 * publish clears the mark and sets `authored_at`, so a form's authored time is
 * `COALESCE(authored_at, created_at)`. `auto_keep_key` names what the draft was
 * kept from (a template slug, or the content of a built-in starter), so opening
 * the same start again reuses it instead of keeping one more identical copy.
 * None of them is part of the form's definition.
 *
 * Backfill: only rows that can be untouched auto-kept drafts are marked:
 * created since the auto-keep shipped (a narrow range on the created_at
 * index), still a draft at their first definition revision, never published
 * and without a single response. A draft someone saved by hand and never
 * changed falls in the same bucket and is equally untouched. Their keys stay
 * null, so they are counted correctly but never reused.
 *
 * Not one transaction, so no lock is held on `forms` beyond each statement: the
 * column add gives up after five seconds instead of queueing every request
 * behind a long transaction, and the index is built concurrently. Every step
 * is idempotent, so a failed run can be retried.
 */
return new class () extends Migration {
    public $withinTransaction = false;

    private const AUTO_KEEP_SHIPPED_AT = '2026-10-06 00:00:00';

    private const KEY_INDEX = 'forms_auto_keep_key_index';

    public function up(): void
    {
        $pgsql = DB::getDriverName() === 'pgsql';

        if (!Schema::hasColumn('forms', 'auto_kept_at')) {
            $this->withLockTimeout($pgsql, function () {
                Schema::table('forms', function (Blueprint $table) {
                    $table->timestamp('authored_at')->nullable();
                    $table->timestamp('auto_kept_at')->nullable();
                    $table->string('auto_keep_key', 191)->nullable();
                });
            });
        }

        if ($pgsql) {
            // A concurrent build that failed leaves an invalid index behind.
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS ' . self::KEY_INDEX);
            DB::statement('CREATE INDEX CONCURRENTLY ' . self::KEY_INDEX
                . ' ON forms (auto_keep_key) WHERE auto_keep_key IS NOT NULL');
        } elseif (!Schema::hasIndex('forms', self::KEY_INDEX)) {
            Schema::table('forms', function (Blueprint $table) {
                $table->index('auto_keep_key', self::KEY_INDEX);
            });
        }

        DB::table('forms')
            ->where('created_at', '>=', self::AUTO_KEEP_SHIPPED_AT)
            ->whereNull('auto_kept_at')
            ->whereNull('authored_at')
            ->where('definition_revision', 1)
            ->whereNull('published_at')
            ->where('visibility', 'draft')
            ->whereNotExists(fn ($submissions) => $submissions
                ->selectRaw('1')
                ->from('form_submissions')
                ->whereColumn('form_submissions.form_id', 'forms.id'))
            ->update(['auto_kept_at' => DB::raw('created_at')]);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS ' . self::KEY_INDEX);
        } elseif (Schema::hasIndex('forms', self::KEY_INDEX)) {
            Schema::table('forms', function (Blueprint $table) {
                $table->dropIndex(self::KEY_INDEX);
            });
        }
        if (Schema::hasColumn('forms', 'auto_kept_at')) {
            Schema::table('forms', function (Blueprint $table) {
                $table->dropColumn(['authored_at', 'auto_kept_at', 'auto_keep_key']);
            });
        }
    }

    private function withLockTimeout(bool $pgsql, callable $statement): void
    {
        if (!$pgsql) {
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
