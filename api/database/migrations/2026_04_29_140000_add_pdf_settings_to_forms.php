<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Formy PDF feature — per-form PDF delivery toggles (Phase 2).
 *
 * `forms.pdf_settings` is a JSON column (one row instead of N booleans)
 * because the PDF feature picks up additional per-channel toggles in
 * later waves (`attach_to_owner_email`, `attach_to_respondent_email`,
 * `show_on_thank_you`, `include_in_webhooks`, `include_in_drive_upload`,
 * `chat_link_appended`, …). A single JSON column keeps the schema flat
 * and avoids `forms`-table migrations on every wave.
 *
 * Idempotent so re-running on already-migrated environments is a no-op.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            if (! Schema::hasColumn('forms', 'pdf_settings')) {
                // Trailing append (no `after()`) — `forms` has many seams
                // landing columns over time; positioning is not worth the
                // cross-driver fragility (MySQL allows `after`, sqlite
                // ignores it, postgres ignores it). Trailing keeps tests
                // happy on every driver our matrix runs.
                $table->json('pdf_settings')->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            if (Schema::hasColumn('forms', 'pdf_settings')) {
                $table->dropColumn('pdf_settings');
            }
        });
    }
};
