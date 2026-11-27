<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Acquisition attribution + activity tracking for the backoffice.
 *
 * `utm_data` (added 2024-09) only captured campaigns that arrived with an
 * explicit UTM query param (nuxt-utm skips everything else), so organic /
 * SEO / direct sign-ups stored nothing about how they found us. These
 * normalized, indexable first-touch columns let the admin surface answer
 * "what page / channel did this user come through" for the whole base and
 * power aggregate trend charts with cheap GROUP BYs. The raw fidelity
 * (term, content, gclid, fbclid, screen, timestamp) lives in the
 * `acquisition_data` JSON blob for per-user drill-down.
 *
 * `last_seen_at` gives a real activity signal (updated by TrackUserActivity)
 * instead of proxying dormancy off the last created form.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('last_seen_at')->nullable()->index();

            // First-touch acquisition, normalized for fast aggregation.
            $table->string('first_utm_source')->nullable()->index();
            $table->string('first_utm_medium')->nullable()->index();
            $table->string('first_utm_campaign')->nullable();
            $table->string('first_landing_page', 2048)->nullable();
            $table->string('first_referrer', 2048)->nullable();
            $table->string('first_referrer_domain')->nullable()->index();
            // organic | paid | social | referral | email | direct
            $table->string('acquisition_channel')->nullable()->index();

            // Full first-touch fidelity: term, content, gclid, fbclid,
            // screen, language, captured_at.
            $table->json('acquisition_data')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn([
                'last_seen_at',
                'first_utm_source',
                'first_utm_medium',
                'first_utm_campaign',
                'first_landing_page',
                'first_referrer',
                'first_referrer_domain',
                'acquisition_channel',
                'acquisition_data',
            ]);
        });
    }
};
