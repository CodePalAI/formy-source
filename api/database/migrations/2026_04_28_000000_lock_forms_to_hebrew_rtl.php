<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Formy: Hebrew-only product mode.
 *
 * Brings the `forms` table in line with the application-level Hebrew-only
 * policy:
 *   - `language` defaults to `he` (was `en`).
 *   - `layout_rtl` defaults to `true` (was `false`).
 *   - existing rows with the legacy English/LTR defaults are migrated to
 *     Hebrew/RTL so historical forms render with the same direction as
 *     newly-created ones.
 *
 * The down migration restores the legacy defaults but does not roll back the
 * data changes — that would silently re-introduce English/LTR rows that the
 * user expects to keep as Hebrew/RTL.
 */
return new class () extends Migration {
    public function up(): void
    {
        // Update existing rows to Hebrew + RTL. We log the affected counts so
        // the migration is auditable from operator logs.
        $languageUpdated = DB::table('forms')->whereNot('language', 'he')->update(['language' => 'he']);
        $layoutUpdated = DB::table('forms')->where('layout_rtl', false)->update(['layout_rtl' => true]);

        logger()->info('formy.hebrew_rtl_migration', [
            'language_updated' => $languageUpdated,
            'layout_rtl_updated' => $layoutUpdated,
        ]);

        Schema::table('forms', function (Blueprint $table) {
            $table->string('language')->default('he')->change();
            $table->boolean('layout_rtl')->default(true)->change();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('language')->default('en')->change();
            $table->boolean('layout_rtl')->default(false)->change();
        });
    }
};
