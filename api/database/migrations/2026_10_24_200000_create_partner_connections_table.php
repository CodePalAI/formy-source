<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * "Came through a partner" as a record of its own.
 *
 * A partner connection is how an account arrived from inside another
 * product (Fireberry, CashCow, Morning) and how far it got there. It is kept
 * apart from first-touch acquisition on purpose: a person can find Formy by
 * search and connect Fireberry a month later, and neither fact may overwrite
 * the other.
 *
 * One row per partner organization, for good: a reinstall finds the same
 * row (Fireberry wipes an app's own storage on uninstall, so Formy is the
 * memory). The funnel columns are first-time stamps, written once.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('partner_connections', function (Blueprint $table) {
            $table->id();

            // fireberry | cashcow | morning
            $table->string('partner', 20);
            // The partner's own id for the organization (Fireberry org GUID,
            // CashCow store id, Morning business id). Lowercased.
            $table->string('external_org_id', 64);
            $table->string('external_org_name')->nullable();

            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('owner_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('installed_by_external_user_id', 64)->nullable();
            $table->string('installed_by_name')->nullable();

            // provisional | verified | token_connected | disconnected
            $table->string('status', 20)->default('provisional');

            $table->timestamp('first_seen_at')->nullable();
            $table->timestamp('verified_at')->nullable();
            $table->timestamp('token_connected_at')->nullable();
            $table->timestamp('disconnected_at')->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamp('last_sync_at')->nullable();
            $table->timestamp('last_error_at')->nullable();
            $table->string('last_error_code', 64)->nullable();

            // Funnel firsts. Written once each, never moved.
            $table->timestamp('first_send_at')->nullable();
            $table->timestamp('first_real_send_at')->nullable();
            $table->timestamp('first_completion_at')->nullable();
            $table->timestamp('first_write_back_at')->nullable();
            $table->timestamp('paid_at')->nullable();

            // Every connection of this organization's sessions is retired by
            // bumping this (disconnect).
            $table->unsignedInteger('session_version')->default(1);

            $table->json('meta')->nullable();
            $table->timestamps();

            $table->unique(['partner', 'external_org_id']);
            $table->index(['workspace_id', 'partner']);
            $table->index(['partner', 'status']);
        });

        // Timing samples and other measurements that need a distribution
        // rather than a first-time stamp (time to first preview, for one).
        Schema::create('partner_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('partner_connection_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('partner', 20);
            $table->string('external_org_id', 64)->nullable();
            $table->string('event', 48);
            $table->string('component', 16)->nullable();
            $table->unsignedInteger('value_ms')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['partner', 'event', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('partner_events');
        Schema::dropIfExists('partner_connections');
    }
};
