<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Adds the `is_signed` flag to form submissions to power the per-tier
 * signed-submission meter (Free is metered on signed submissions only;
 * unsigned submissions remain unlimited on every tier).
 *
 * The composite index matches the meter query in
 * `PlanPolicy::signedSubmissionsUsed()` — it filters by `form_id`,
 * `is_signed`, `status` and orders/bounds by `created_at` (rolling window).
 *
 * Historical rows are backfilled by the idempotent
 * `submissions:backfill-signed` command, which inspects each form's
 * `signature`-type properties against stored submission data.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('form_submissions', function (Blueprint $table) {
            $table->boolean('is_signed')->default(false)->after('status');
            $table->index(
                ['form_id', 'is_signed', 'status', 'created_at'],
                'form_submissions_signed_meter_index'
            );
        });
    }

    public function down(): void
    {
        Schema::table('form_submissions', function (Blueprint $table) {
            $table->dropIndex('form_submissions_signed_meter_index');
            $table->dropColumn('is_signed');
        });
    }
};
