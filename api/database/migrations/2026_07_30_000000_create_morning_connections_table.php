<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Morning (חשבונית ירוקה) credential storage.
 *
 * Deliberately separate from `form_integrations.data`, which is serialized
 * verbatim to the frontend by FormIntegrationResource. Morning API keys can
 * issue real fiscal documents against a customer's accounting business, so
 * they live in their own table with encrypted columns and an admin-only
 * policy, and are never part of an integration payload.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('morning_connections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('name');

            // `sandbox` | `production`. Immutable once a form integration
            // references the connection: production credentials must never be
            // sent to the sandbox host, or vice versa.
            $table->string('environment');

            // `api_key` (ships first) | `partner` (dark until Morning
            // approves Formy as a partner).
            $table->string('auth_mode')->default('api_key');

            // Encrypted at rest via Eloquent `encrypted` casts. Both are
            // secrets: Morning's key id is half of the token exchange.
            $table->text('api_key_id')->nullable();
            $table->text('api_key_secret')->nullable();

            // Non-secret display fingerprint (last 4 of the key id) plus a
            // monotonically increasing version. The version is part of the
            // bearer-token cache key and is stamped onto every issuance, so a
            // rotation invalidates cached tokens without rewriting history.
            $table->string('credential_fingerprint')->nullable();
            $table->unsignedInteger('credential_version')->default(1);

            // pending | verified | invalid | revoked | plan_paused
            $table->string('status')->default('pending');

            // Safe-to-display business identity returned by Morning at
            // verification time (name, id). Never the full provider response.
            $table->json('business')->nullable();

            $table->timestamp('last_verified_at')->nullable();
            $table->timestamp('last_error_at')->nullable();
            $table->string('last_error_code')->nullable();
            $table->text('last_error_message')->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'status']);
            $table->index(['workspace_id', 'environment']);
        });

        Schema::create('morning_partner_connection_attempts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();

            // Only the hash of the single-use state is stored, so a leaked
            // database row cannot be replayed against the callback.
            $table->string('state_hash')->unique();
            $table->string('environment');

            // pending | consumed | expired | failed
            $table->string('status')->default('pending');
            $table->string('failure_reason')->nullable();

            // Set only after the returned secret has been atomically
            // encrypted into a connection. The secret itself is never stored
            // on this row.
            $table->foreignId('morning_connection_id')->nullable()
                ->constrained('morning_connections')->nullOnDelete();

            $table->timestamp('expires_at');
            $table->timestamp('consumed_at')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'status']);
            $table->index('expires_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('morning_partner_connection_attempts');
        Schema::dropIfExists('morning_connections');
    }
};
