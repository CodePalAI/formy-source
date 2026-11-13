<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The Paddle discount a subscription carries, as last reported by the
 * `subscription.*` webhooks.
 *
 * Cashier keeps no record of it, so the customer's billing screen quoted the
 * list price to a nonprofit paying half of it, and nothing could tell an
 * approved discount from one that went missing.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->string('paddle_discount_id')->nullable();
            // recurring | one-off, as Paddle reports it.
            $table->string('discount_type', 16)->nullable();
            $table->timestamp('discount_ends_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->dropColumn(['paddle_discount_id', 'discount_type', 'discount_ends_at']);
        });
    }
};
