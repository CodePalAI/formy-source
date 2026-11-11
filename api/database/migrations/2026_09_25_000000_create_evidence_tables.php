<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('evidence_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->unsignedBigInteger('form_id')->index();
            $table->foreignId('form_submission_id')->nullable()->unique()->constrained('form_submissions')->nullOnDelete();
            $table->string('profile', 64);
            $table->string('environment', 32);
            $table->string('status', 32)->index();
            $table->string('purpose_code', 64);
            $table->string('allowlist_version', 32);
            $table->string('signer_capacity', 32);
            $table->json('payer')->nullable();
            $table->string('lease_id')->nullable();
            $table->unsignedInteger('epoch')->nullable();
            $table->string('definition_digest', 80)->nullable();
            $table->string('approval_input_digest', 80)->nullable();
            $table->string('consent_event_digest', 80)->nullable();
            $table->string('manifest_digest', 80)->nullable();
            $table->json('manifest_attestation')->nullable();
            $table->uuid('completion_id')->nullable()->unique();
            $table->longText('completion_payload')->nullable();
            $table->string('completion_payload_digest', 80)->nullable();
            $table->longText('completion_jws')->nullable();
            $table->string('completion_digest', 80)->nullable();
            $table->uuid('decision_id')->nullable();
            $table->unsignedInteger('decided_epoch')->nullable();
            $table->date('inventory_date')->nullable();
            $table->json('inventory_proof')->nullable();
            $table->json('delivery_attestation')->nullable();
            $table->string('certificate_digest', 80)->nullable();
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->timestamp('next_attempt_at')->nullable()->index();
            $table->timestamp('locked_until')->nullable()->index();
            $table->string('lock_token', 64)->nullable();
            $table->string('attention_reason', 64)->nullable();
            $table->json('attention_detail')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->timestamp('access_revoked_at')->nullable();
            $table->timestamps();

            $table->index(['status', 'next_attempt_at']);
            $table->index(['workspace_id', 'status']);
        });

        Schema::create('evidence_objects', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('evidence_request_id')->constrained('evidence_requests')->cascadeOnDelete();
            $table->string('role', 32);
            $table->string('name')->nullable();
            $table->string('media_type', 128);
            $table->unsignedBigInteger('bytes');
            $table->string('digest', 80);
            $table->string('disk');
            $table->string('path');
            $table->string('plane_state', 24)->default('staged');
            $table->json('receipt')->nullable();
            $table->string('receipt_digest', 80)->nullable();
            $table->timestamps();

            $table->unique(['evidence_request_id', 'digest']);
        });

        Schema::create('evidence_outbox', function (Blueprint $table) {
            $table->id();
            $table->string('topic');
            $table->foreignUuid('evidence_request_id')->nullable()->constrained('evidence_requests')->cascadeOnDelete();
            $table->string('idempotency_key')->unique();
            $table->json('payload');
            $table->timestamp('available_at')->nullable()->index();
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->timestamp('locked_until')->nullable()->index();
            $table->timestamp('processed_at')->nullable();
            $table->text('last_error')->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_capture_leases', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->unsignedInteger('epoch');
            $table->string('state', 32);
            $table->timestamp('issued_at');
            $table->timestamp('expires_at')->index();
            $table->timestamps();
        });

        Schema::create('evidence_deliveries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('evidence_request_id')->constrained('evidence_requests')->cascadeOnDelete();
            $table->string('channel', 24);
            $table->string('recipient_masked')->nullable();
            $table->string('recipient_digest', 80)->nullable();
            $table->string('token_digest', 80)->unique();
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->uuid('reissued_from')->nullable();
            $table->unsignedInteger('access_count')->default(0);
            $table->timestamp('last_accessed_at')->nullable();
            $table->string('created_by', 64)->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_control_changes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('action', 64);
            $table->json('scope')->nullable();
            $table->json('parameters')->nullable();
            $table->string('payload_digest', 80);
            $table->string('safety_direction', 24);
            $table->string('status', 24)->index();
            $table->unsignedBigInteger('proposed_by')->nullable()->index();
            $table->json('approvers')->nullable();
            $table->unsignedSmallInteger('required_approvals')->default(1);
            $table->timestamp('not_before')->nullable();
            $table->timestamp('expires_at')->nullable();
            $table->text('emergency_reason')->nullable();
            $table->unsignedBigInteger('executed_by')->nullable()->index();
            $table->timestamp('executed_at')->nullable();
            $table->json('result')->nullable();
            $table->timestamps();
        });

        Schema::create('admin_security_keys', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('name');
            $table->string('credential_id')->unique();
            $table->json('credential');
            $table->unsignedBigInteger('sign_count')->default(0);
            $table->timestamp('last_used_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_step_ups', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignUuid('admin_security_key_id')->nullable()->constrained('admin_security_keys')->nullOnDelete();
            $table->string('purpose', 64);
            $table->string('payload_digest', 80);
            $table->timestamp('verified_at');
            $table->timestamp('expires_at')->index();
            $table->timestamp('consumed_at')->nullable();
            $table->string('ip_address', 64)->nullable();
            $table->text('user_agent')->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_holds', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('scope_type', 32);
            $table->string('scope_ref');
            $table->string('reason_code', 32);
            $table->text('note')->nullable();
            $table->json('placed_by')->nullable();
            $table->timestamp('placed_at');
            $table->timestamp('released_at')->nullable();
            $table->json('released_by')->nullable();
            $table->uuid('release_change_id')->nullable();
            $table->timestamps();
            $table->index(['scope_type', 'scope_ref']);
        });

        Schema::create('evidence_status_notices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('level', 24);
            $table->text('message_he');
            $table->text('message_en');
            $table->unsignedBigInteger('posted_by')->nullable()->index();
            $table->timestamp('posted_at');
            $table->timestamp('cleared_at')->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_incident_notices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('kind', 64);
            $table->longText('body');
            $table->unsignedBigInteger('prepared_by')->nullable()->index();
            $table->timestamp('prepared_at');
            $table->timestamp('sent_at')->nullable();
            $table->unsignedBigInteger('sent_by')->nullable()->index();
            $table->string('sent_via')->nullable();
            $table->string('reference')->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_legacy_snapshots', function (Blueprint $table) {
            $table->uuid('id')->primary();
            // Highest form_submissions.id covered (architecture §3.4), not a time.
            $table->unsignedBigInteger('watermark');
            $table->unsignedBigInteger('previous_watermark')->default(0);
            $table->timestamp('taken_at');
            $table->unsignedBigInteger('tree_size')->default(0);
            $table->string('root_digest', 80)->nullable();
            $table->longText('root_jws')->nullable();
            $table->json('counts')->nullable();
            $table->string('status', 24)->index();
            $table->text('error')->nullable();
            $table->timestamps();
        });

        Schema::create('evidence_legacy_leaves', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('evidence_legacy_snapshot_id')->constrained('evidence_legacy_snapshots')->cascadeOnDelete();
            $table->unsignedBigInteger('form_submission_id')->index();
            $table->string('submission_ref');
            $table->string('evidence_digest', 80);
            $table->string('seal_status', 24);
            $table->string('nonce');
            $table->unsignedBigInteger('leaf_index');
            $table->timestamps();

            $table->unique(['evidence_legacy_snapshot_id', 'submission_ref'], 'ell_snapshot_submission_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('evidence_legacy_leaves');
        Schema::dropIfExists('evidence_legacy_snapshots');
        Schema::dropIfExists('evidence_incident_notices');
        Schema::dropIfExists('evidence_status_notices');
        Schema::dropIfExists('evidence_holds');
        Schema::dropIfExists('evidence_step_ups');
        Schema::dropIfExists('admin_security_keys');
        Schema::dropIfExists('evidence_control_changes');
        Schema::dropIfExists('evidence_deliveries');
        Schema::dropIfExists('evidence_capture_leases');
        Schema::dropIfExists('evidence_outbox');
        Schema::dropIfExists('evidence_objects');
        Schema::dropIfExists('evidence_requests');
    }
};
