<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tells a staff grant apart from the automatic signature-form trial.
 *
 * Both run through `pro_grant_offers` so they share the reminder, downgrade
 * and ended-email lifecycle. `source` is what lets the emails and the in-app
 * banner speak of a trial rather than a gift, and what makes "one trial per
 * account, ever" checkable. Existing rows are all staff grants.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            // admin | trial
            $table->string('source', 16)->default('admin')->after('granted_by_id');
            $table->index(['user_id', 'source']);
        });

        // The service checks under a user lock; this makes a second trial for
        // the same account impossible even if that check is ever bypassed.
        // Partial indexes exist on PostgreSQL and SQLite; MySQL deployments
        // are self-hosted with pricing off, so they never start a trial.
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement("CREATE UNIQUE INDEX pro_grant_offers_one_trial_per_user ON pro_grant_offers (user_id) WHERE source = 'trial'");
        }
    }

    public function down(): void
    {
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('DROP INDEX IF EXISTS pro_grant_offers_one_trial_per_user');
        }

        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->dropIndex(['user_id', 'source']);
            $table->dropColumn('source');
        });
    }
};
