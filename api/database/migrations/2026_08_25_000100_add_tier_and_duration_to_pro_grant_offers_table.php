<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Admin grants stopped being Pro-only: a moderator can now gift any paid tier
 * (Lite / Basic / Pro / Unlimited) for a duration expressed in days, weeks or
 * months.
 *
 * `number_of_days` stays, populated with the day-count equivalent, because the
 * lifecycle command, the backoffice and the emails all still read it — but it
 * is no longer the source of truth for the end date. A "1 month" grant must
 * land on the same day of the next month rather than 30 days later, so the
 * amount and the unit are stored as written and the date arithmetic is done
 * from them.
 *
 * Existing rows are backfilled as Pro grants measured in days, which is exactly
 * what they were.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            // lite | basic | pro | enterprise
            $table->string('tier')->default('pro')->after('granted_by_id');
            $table->unsignedSmallInteger('duration_amount')->nullable()->after('number_of_days');
            // day | week | month
            $table->string('duration_unit', 16)->nullable()->after('duration_amount');
        });

        DB::table('pro_grant_offers')
            ->whereNull('duration_amount')
            ->update([
                'duration_amount' => DB::raw('number_of_days'),
                'duration_unit' => 'day',
            ]);
    }

    public function down(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->dropColumn(['tier', 'duration_amount', 'duration_unit']);
        });
    }
};
