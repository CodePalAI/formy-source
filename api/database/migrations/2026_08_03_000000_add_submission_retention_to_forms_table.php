<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Automatic submission retention — opt-in, per form.
 *
 * Both columns are nullable and stay NULL for every existing form, so the
 * default behaviour is unchanged: submissions are kept forever until an owner
 * deliberately configures a retention window.
 *
 * The motivation is regulatory rather than operational. Israel's Privacy
 * Protection Law amendment 13 (in force since August 2025) requires data
 * minimisation — personal data may not be kept beyond the purpose it was
 * collected for. Formy customers routinely collect national ID numbers, health
 * details and HR data, so a "delete responses after N days" control is a
 * compliance instrument they need, not a convenience.
 *
 * The composite index backs the purge query, which always filters by form and
 * then by age.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->unsignedSmallInteger('submission_retention_value')->nullable();
            $table->string('submission_retention_unit', 10)->nullable();
        });

        Schema::table('form_submissions', function (Blueprint $table) {
            $table->index(['form_id', 'updated_at'], 'form_submissions_form_id_updated_at_index');
        });
    }

    public function down(): void
    {
        Schema::table('form_submissions', function (Blueprint $table) {
            $table->dropIndex('form_submissions_form_id_updated_at_index');
        });

        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn([
                'submission_retention_value',
                'submission_retention_unit',
            ]);
        });
    }
};
