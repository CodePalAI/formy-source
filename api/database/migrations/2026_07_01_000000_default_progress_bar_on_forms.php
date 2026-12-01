<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Formy: progress bar on by default.
 *
 * The public-form visual uplift turns the respondent progress bar on by
 * default. This brings the `forms` table in line:
 *   - the `show_progress_bar` column default flips false -> true, so new
 *     rows (and any omitted-field save) follow the client `initForm()` /
 *     `setFormDefaults()` default.
 *   - existing rows still on the legacy `false` default are backfilled to
 *     `true` so historical forms match newly-created ones.
 *
 * Mirrors the backfill pattern in
 * 2026_04_28_000000_lock_forms_to_hebrew_rtl.php. The down migration restores
 * the legacy column default but does not roll back the data change — that
 * would silently re-hide the progress bar on forms the user expects to keep
 * it on.
 */
return new class () extends Migration {
    public function up(): void
    {
        // Backfill existing rows to match the new default. We log the affected
        // count so the migration is auditable from operator logs.
        $updated = DB::table('forms')
            ->where('show_progress_bar', false)
            ->update(['show_progress_bar' => true]);

        logger()->info('formy.default_progress_bar_migration', [
            'show_progress_bar_updated' => $updated,
        ]);

        Schema::table('forms', function (Blueprint $table) {
            $table->boolean('show_progress_bar')->default(true)->change();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->boolean('show_progress_bar')->default(false)->change();
        });
    }
};
