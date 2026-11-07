<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CashCow (קאש קאו) stores and the requests that link them to a workspace.
 *
 * A store row exists from the first time a merchant opens the app inside
 * CashCow — before anyone has linked it — because that is when Formy first
 * learns who the store is. Linking fills `workspace_id`; disconnecting empties
 * it and wipes the account token, so Formy keeps no credential for a store
 * that is no longer connected. See docs/cashcow-integration-runbook.md.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('cashcow_stores', function (Blueprint $table) {
            $table->id();

            // CashCow's `current_store_id`, which is also the `store_id`
            // global on every storefront page.
            $table->unsignedBigInteger('cashcow_store_id')->unique();
            $table->string('cashcow_account_id', 64)->nullable();

            $table->string('name')->nullable();
            $table->string('owner_name')->nullable();
            $table->string('owner_email')->nullable();
            $table->json('store_urls')->nullable();

            // Encrypted at rest; the credential for CashCow's API on the
            // merchant's behalf. The fingerprint tells a rotation from a
            // repeat without decrypting anything.
            $table->text('account_token')->nullable();
            $table->string('account_token_fingerprint', 64)->nullable();
            $table->string('permissions')->nullable();

            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('linked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('linked_at')->nullable();

            // active | access_lost | disconnected
            $table->string('status', 20)->default('active');

            // Part of every settings-page session token. Bumped on disconnect
            // so a session minted before it stops working at once.
            $table->unsignedInteger('session_version')->default(1);

            $table->timestamp('last_launch_at')->nullable();
            $table->timestamp('account_refreshed_at')->nullable();
            $table->timestamp('access_lost_at')->nullable();
            $table->timestamp('disconnected_at')->nullable();
            $table->foreignId('disconnected_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();

            $table->index(['workspace_id', 'status']);
        });

        Schema::create('cashcow_link_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cashcow_store_id')->constrained('cashcow_stores')->cascadeOnDelete();

            // Only the SHA-256 of the state is stored; the raw value lives in
            // the popup URL and nowhere else.
            $table->string('state_hash', 64)->unique();

            // pending | approved | cancelled | expired
            $table->string('status', 20)->default('pending');
            $table->timestamp('expires_at');

            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('approved_at')->nullable();

            $table->timestamps();

            $table->index(['cashcow_store_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cashcow_link_requests');
        Schema::dropIfExists('cashcow_stores');
    }
};
