<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * /admin/costs: what each vendor told us, and what we decided about it.
 *
 * `api_cost_snapshots` holds one row per check of one provider (config/costs.php):
 * numbers only, never a key or a provider's error body. Burn rate and runway
 * are read back from these rows.
 *
 * `api_cost_providers` holds one row per provider: the thresholds an admin set,
 * the balance they recorded for a provider with no balance API, and the alert
 * state that keeps CostAlerts from repeating itself.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('api_cost_snapshots', function (Blueprint $table) {
            $table->id();
            $table->string('provider', 40);
            // ok | error | setup_needed
            $table->string('outcome', 20);
            // The status evaluated when the check ran (CostStatus).
            $table->string('status', 20);
            $table->string('error_code', 64)->nullable();

            $table->decimal('balance', 18, 4)->nullable();
            $table->string('balance_unit', 16)->nullable();
            $table->boolean('balance_estimated')->default(false);

            $table->decimal('quota_used', 20, 2)->nullable();
            $table->decimal('quota_limit', 20, 2)->nullable();
            $table->string('quota_unit', 32)->nullable();
            $table->string('quota_period', 16)->nullable();
            $table->timestamp('quota_resets_at')->nullable();

            $table->decimal('spend_mtd', 14, 4)->nullable();
            $table->decimal('spend_forecast', 14, 4)->nullable();
            $table->decimal('spend_per_day', 14, 4)->nullable();
            $table->string('spend_currency', 3)->nullable();
            // provider | internal
            $table->string('spend_source', 16)->nullable();

            $table->json('details')->nullable();
            $table->timestamp('checked_at');
            $table->timestamp('created_at')->nullable();

            $table->index(['provider', 'checked_at']);
            $table->index('checked_at');
        });

        Schema::create('api_cost_providers', function (Blueprint $table) {
            $table->id();
            $table->string('provider', 40)->unique();
            // Threshold and budget overrides an admin saved.
            $table->json('settings')->nullable();

            // For a provider with no balance API: what the admin recorded.
            $table->decimal('manual_balance', 18, 4)->nullable();
            $table->timestamp('manual_balance_at')->nullable();
            $table->foreignId('manual_balance_by')->nullable()->constrained('users')->nullOnDelete();

            $table->string('last_status', 20)->nullable();
            $table->timestamp('last_checked_at')->nullable();
            $table->timestamp('last_success_at')->nullable();
            $table->unsignedInteger('consecutive_errors')->default(0);
            // The last time the provider refused us for want of credit.
            $table->timestamp('last_exhausted_at')->nullable();

            // What the owner was last told: low | critical | error, or null
            // once a recovery has been sent.
            $table->string('alert_status', 20)->nullable();
            $table->timestamp('alert_sent_at')->nullable();

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('api_cost_providers');
        Schema::dropIfExists('api_cost_snapshots');
    }
};
