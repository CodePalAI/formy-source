<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per (form integration, submission) — the idempotency ledger.
 *
 * Morning documents cannot be edited or deleted once issued, and the provider
 * documents no request idempotency key, so preventing a duplicate is entirely
 * Formy's responsibility. The unique constraint below is what makes that
 * possible: an event replay, a queue retry, two workers racing, or a manual
 * reprocess all converge on this one row, and only the worker that wins the
 * conditional state transition is allowed to call the provider.
 *
 * The row is also the audit trail. It deliberately stores a redacted
 * configuration snapshot and a canonical request hash rather than the request
 * body, so history survives a configuration change without retaining the
 * customer's personal data.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('morning_document_issuances', function (Blueprint $table) {
            $table->id();

            $table->foreignId('form_integration_id')->constrained()->cascadeOnDelete();

            // Nulled rather than cascaded when a submission is deleted. The
            // customer may erase the personal data behind a document, but the
            // fact that a document was issued — its number, reference and
            // amounts — is the audit link their accountant needs, and this row
            // holds no personal data of its own. NULL also cannot collide on
            // the unique index below, and a deleted submission can never be
            // resubmitted under the same id, so idempotency is unaffected.
            $table->foreignId('form_submission_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('morning_connection_id')->nullable()->constrained()->nullOnDelete();

            // pending | processing | succeeded | failed_safe | uncertain
            // | review_required | skipped_logic | skipped_plan
            $table->string('state')->default('pending');

            $table->unsignedInteger('attempts')->default(0);
            $table->timestamp('claimed_at')->nullable();
            $table->string('claim_token', 64)->nullable();

            // Which credentials produced this. A rotation must not rewrite
            // what an older issuance was actually signed with.
            $table->unsignedInteger('credential_version')->nullable();
            $table->string('environment')->nullable();

            // The stable, non-secret marker written onto the document. This is
            // how an uncertain outcome gets reconciled by search instead of
            // being retried into a duplicate.
            $table->string('reference')->nullable();
            $table->index('reference');

            // sha256 of the canonical request. Proves a document found at the
            // provider corresponds to this row's inputs.
            $table->string('request_hash', 64)->nullable();

            // Redacted: amounts, type, currency, flags. No customer contact
            // details, no full request body, no raw provider response.
            $table->json('config_snapshot')->nullable();

            // created | matched | enriched | ambiguous
            $table->string('client_match')->nullable();
            $table->string('morning_client_id')->nullable();

            $table->string('document_id')->nullable();
            $table->string('document_number')->nullable();
            $table->unsignedInteger('document_type')->nullable();
            $table->text('document_url')->nullable();

            $table->string('error_code')->nullable();
            $table->text('error_message')->nullable();

            // Why this row will not be retried automatically, and what a human
            // needs to do about it.
            $table->string('review_reason')->nullable();
            $table->timestamp('reviewed_at')->nullable();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamp('issued_at')->nullable();
            $table->timestamps();

            // The whole point of the table.
            $table->unique(
                ['form_integration_id', 'form_submission_id'],
                'morning_issuance_unique',
            );

            $table->index(['workspace_id', 'state']);
            $table->index(['form_integration_id', 'state']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('morning_document_issuances');
    }
};
