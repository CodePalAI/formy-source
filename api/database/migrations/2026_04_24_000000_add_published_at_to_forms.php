<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Phase 4 (Formy MVP — Dashboard parity).
 *
 * Adds a nullable `published_at` timestamp so the dashboard can show a stable
 * "first published" date column independent of `updated_at`. Backfills any row
 * that is currently `visibility = 'public'` to `updated_at` so existing
 * published forms render with a non-null published date in the UI.
 *
 * The value is set on the FIRST transition `draft -> public` and preserved on
 * subsequent toggles, so the column reflects the original publish moment.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->timestamp('published_at')->nullable()->after('visibility');
        });

        // Backfill: existing public forms get their updated_at as a best-effort
        // first-publish date. Drafts and closed forms remain null.
        DB::table('forms')
            ->where('visibility', 'public')
            ->whereNull('published_at')
            ->update(['published_at' => DB::raw('updated_at')]);
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('published_at');
        });
    }
};
