<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Idempotency ledger for inbound Paddle Billing webhooks.
 *
 * Paddle retries a delivery for up to three days whenever it does not get a
 * 2xx, and the same event also arrives again whenever we time out *after*
 * having already applied it. Nothing in Cashier-Paddle dedupes, so a retry
 * re-runs every handler: re-stamping dunning clocks, re-dispatching the
 * Make.com past-due webhook, and re-sending the failed-payment email.
 *
 * The unique index is the actual lock. We claim an event with an
 * insert-or-ignore (atomic in MySQL, Postgres and SQLite alike) rather than a
 * select-then-insert, which would still race two concurrent deliveries.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('paddle_webhook_events', function (Blueprint $table) {
            $table->id();
            // Paddle's `event_id` (falling back to `notification_id`). Unique
            // per event, and stable across retries of that event.
            $table->string('event_id')->unique();
            $table->string('event_type')->nullable();
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('paddle_webhook_events');
    }
};
