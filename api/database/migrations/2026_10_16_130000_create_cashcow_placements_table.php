<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Formy forms shown on a CashCow storefront.
 *
 * One row per form-in-a-place: a floating button, a popup or a form inside a
 * page. The storefront loader reads only active rows of connected stores, as
 * public data (form slug, title and the merchant's display choices), through
 * GET /cashcow/storefront/v1/config.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('cashcow_placements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cashcow_store_id')->constrained('cashcow_stores')->cascadeOnDelete();
            $table->foreignId('form_id')->constrained('forms')->cascadeOnDelete();

            // button | popup | inline
            $table->string('mode', 12);
            // active | paused
            $table->string('status', 12)->default('active');
            $table->unsignedSmallInteger('position')->default(0);

            // Where it shows: { scope, home, products{enabled,ids}, categories, content{enabled,paths}, thank_you }
            $table->json('pages');
            // How it looks: { label, color, side }
            $table->json('appearance')->nullable();
            // When a popup opens: { kind: delay|scroll|exit, seconds, percent }
            $table->json('trigger')->nullable();
            // How often a popup may reopen: { kind: session|days, days }
            $table->json('frequency')->nullable();
            // Thank-you page values for form fields: { order_id, total, products } => field id
            $table->json('prefill')->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['cashcow_store_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cashcow_placements');
    }
};
