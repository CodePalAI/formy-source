<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('mcp_operations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->uuid('principal_id');
            $table->uuid('client_id');
            $table->uuid('connection_id')->index();
            $table->uuid('consent_id');
            $table->unsignedInteger('consent_version');
            $table->unsignedInteger('policy_version');
            $table->string('operation_type', 128);
            $table->unsignedInteger('operation_version');
            $table->unsignedInteger('schema_version');
            $table->char('idempotency_scope', 64);
            $table->char('idempotency_hash', 64);
            $table->char('request_hash', 64);
            $table->char('proposal_hash', 64);
            $table->char('binding_hash', 64);
            $table->char('authority_fingerprint', 64);
            $table->longText('credential_ciphertext')->nullable();
            $table->longText('request_ciphertext')->nullable();
            $table->longText('proposal_ciphertext')->nullable();
            $table->longText('result_ciphertext')->nullable();
            $table->enum('state', [
                'awaiting_approval', 'queued', 'running', 'accepted', 'delivered',
                'succeeded', 'partially_succeeded', 'failed', 'cancelled',
                'uncertain', 'expired', 'denied', 'revoked', 'stale',
            ]);
            $table->string('failure_code', 40)->nullable();
            $table->timestampTz('expires_at');
            $table->timestampTz('retain_until');
            $table->timestampTz('committed_at')->nullable();
            $table->timestampTz('started_at')->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('cancel_requested_at')->nullable();
            $table->timestampTz('payload_pruned_at')->nullable();
            $table->timestampsTz();
            $table->unique(['idempotency_scope', 'idempotency_hash'], 'mcp_operation_idempotency');
            $table->index(['user_id', 'client_id', 'created_at']);
            $table->index(['state', 'expires_at']);
            $table->index(['payload_pruned_at', 'retain_until']);
            $table->index(['user_id', 'payload_pruned_at', 'id'], 'mcp_operation_privacy_sweep');
        });

        Schema::create('mcp_approvals', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('operation_id')->unique()->constrained('mcp_operations');
            $table->char('proposal_hash', 64);
            $table->char('binding_hash', 64);
            $table->char('handoff_hash', 64);
            $table->text('handoff_ciphertext')->nullable();
            $table->enum('state', ['pending', 'approved', 'denied', 'expired', 'revoked', 'stale', 'cancelled']);
            $table->unsignedBigInteger('bound_user_id')->nullable();
            $table->char('browser_session_hash', 64)->nullable();
            $table->char('decision_hash', 64)->nullable();
            $table->unsignedSmallInteger('decision_attempts')->default(0);
            $table->timestampTz('expires_at');
            $table->timestampTz('bound_at')->nullable();
            $table->timestampTz('decision_expires_at')->nullable();
            $table->timestampTz('decided_at')->nullable();
            $table->timestampTz('consumed_at')->nullable();
            $table->timestampsTz();
            $table->index(['state', 'expires_at']);
        });

        Schema::create('mcp_outbox_effects', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('operation_id')->constrained('mcp_operations');
            $table->unsignedSmallInteger('position');
            $table->char('effect_key', 64)->unique();
            $table->string('executor', 80);
            $table->char('payload_hash', 64);
            $table->char('destination_hash', 64);
            $table->longText('payload_ciphertext')->nullable();
            $table->longText('result_ciphertext')->nullable();
            $table->enum('state', [
                'pending', 'leased', 'sending', 'accepted', 'delivered',
                'succeeded', 'failed', 'cancelled', 'uncertain',
            ]);
            $table->string('failure_code', 40)->nullable();
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->unsignedBigInteger('fence')->default(0);
            $table->timestampTz('available_at');
            $table->timestampTz('lease_until')->nullable();
            $table->timestampTz('send_started_at')->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('last_dispatched_at')->nullable();
            $table->timestampTz('payload_pruned_at')->nullable();
            $table->timestampsTz();
            $table->unique(['operation_id', 'position']);
            $table->index(['state', 'available_at', 'last_dispatched_at'], 'mcp_outbox_due');
            $table->index(['state', 'lease_until']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_outbox_effects');
        Schema::dropIfExists('mcp_approvals');
        Schema::dropIfExists('mcp_operations');
    }
};
