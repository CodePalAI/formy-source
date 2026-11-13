<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Durable monthly counters for the metered capabilities that cost us money
 * per use — AI generations and WhatsApp/SMS credits.
 *
 * Deliberately a table and not a cache key. The existing abuse ceilings live
 * in the cache because losing one only re-opens an hour of headroom; losing a
 * *billing* quota hands every account a fresh month of paid capacity, and a
 * cache flush is an ordinary deploy-time event. The row is also the only
 * record of what a customer consumed, which is what a billing dispute asks for.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('plan_usage_counters', function (Blueprint $table) {
            $table->id();
            // 'workspace' or 'user' — messaging is charged to the workspace
            // that sent it, AI to the account that prompted it.
            $table->string('scope_type', 32);
            $table->unsignedBigInteger('scope_id');
            $table->string('metric', 64);
            // Calendar period key, 'YYYY-MM'.
            $table->string('period', 16);
            $table->unsignedInteger('used')->default(0);
            $table->timestamps();

            $table->unique(['scope_type', 'scope_id', 'metric', 'period'], 'plan_usage_counters_unique');
            $table->index(['metric', 'period']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('plan_usage_counters');
    }
};
