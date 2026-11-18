<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Which unfinished checkouts the founder has already been told about.
 *
 * One row per checkout attempt (the browser's `attempt_id` from the
 * checkout-evidence contract) that `formy:abandoned-checkout-alerts` has
 * decided on, whatever the decision: alerted, paid in the meantime, held back
 * by the per-user cap, or a repeat of an already reported transaction. An
 * attempt is decided exactly once, so a held-back attempt is never reported
 * hours later when the cap lapses.
 *
 * A table rather than the cache, like `signature_quota_notifications`: a deploy
 * can empty the cache, and forgetting would repeat every alert of the day.
 * The unique attempt id is the lock; a duplicate insert is a no-op.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('abandoned_checkout_alerts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('attempt_id', 36)->unique();
            // Paddle's `txn_…`, when the attempt got that far. Indexed because
            // a transaction is reported once, however many attempts reopen it.
            $table->string('transaction_id', 64)->nullable()->index();
            $table->string('outcome', 16);
            $table->timestamp('opened_at')->nullable();
            $table->timestamp('alerted_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'alerted_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('abandoned_checkout_alerts');
    }
};
