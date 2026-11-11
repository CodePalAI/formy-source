<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Dunning bookkeeping for subscriptions Paddle has moved to `past_due`.
 *
 * Cashier only mirrors `transaction.completed`, so a failed renewal leaves no
 * local trace at all: without these columns we cannot tell how long a
 * subscription has been past due, cannot avoid re-sending the same nudge, and
 * cannot rebuild the payment-method-update link (which needs the *failed*
 * transaction id).
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->timestamp('past_due_since')->nullable();
            $table->string('past_due_transaction_id')->nullable();
            $table->timestamp('past_due_day3_notified_at')->nullable();
            $table->timestamp('past_due_day7_notified_at')->nullable();
        });

        // Subscriptions that were already past due when this shipped have no
        // transition timestamp to work from. `updated_at` is the closest
        // proxy: the Paddle webhook that set `past_due` was the last write.
        DB::table('subscriptions')
            ->where('status', 'past_due')
            ->whereNull('past_due_since')
            ->update(['past_due_since' => DB::raw('updated_at')]);
    }

    public function down(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->dropColumn([
                'past_due_since',
                'past_due_transaction_id',
                'past_due_day3_notified_at',
                'past_due_day7_notified_at',
            ]);
        });
    }
};
