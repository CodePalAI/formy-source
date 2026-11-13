<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One-shot markers for user lifecycle milestones, mirroring form_email_events.
 *
 * The unique key is what makes an announcement idempotent across the several
 * roads that reach the same milestone: the verification listener, the sweep
 * that covers social signups, and a retried queue job all attempt the same
 * claim, and exactly one wins.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('user_email_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('event_key');
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'event_key']);
        });

        // Everyone already verified is backfilled as processed. Without this,
        // switching the feature on would announce verification for the entire
        // existing user base at once and open a first-form journey for every
        // account that has been dormant for a year.
        DB::table('user_email_events')->insertUsing(
            ['user_id', 'event_key', 'created_at', 'updated_at', 'processed_at'],
            DB::table('users')
                ->whereNotNull('email_verified_at')
                ->selectRaw("id, 'user.email_verified', email_verified_at, email_verified_at, CURRENT_TIMESTAMP"),
        );
    }

    public function down(): void
    {
        Schema::dropIfExists('user_email_events');
    }
};
