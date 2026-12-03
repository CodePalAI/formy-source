<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per (Sheets connection, response) for connections that write one
 * spreadsheet row per line item.
 *
 * Appending to a spreadsheet has no idempotency key. The generic integration
 * listener re-runs every integration from scratch on retry, which is tolerable
 * when the result is a second email and unacceptable when the result is a
 * second set of budget lines in someone's accounts. Splitting one response
 * into several rows makes that worse, not better: a partial retry can leave
 * four rows where three belong.
 *
 * The unique constraint below is what prevents it. An event replay, a queue
 * retry, two workers racing, or a scheduled recovery pass all converge on this
 * one row, and only the worker that wins the conditional state transition may
 * call Google.
 *
 * Unlike the accounting ledger this pattern is borrowed from, the payload here
 * is the customer's own answers, so it is held only as long as a retry could
 * still need it and cleared once delivery is settled. What survives is the
 * evidence — reference, row counts, outcome — which carries no answers.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('sheets_submission_deliveries', function (Blueprint $table) {
            $table->id();

            $table->foreignId('form_integration_id')->constrained()->cascadeOnDelete();

            // Nulled rather than cascaded when a response is deleted. The rows
            // in Google outlive the response — Formy cannot reach in and
            // remove them — so the record of what was written has to outlive
            // it too, or an owner asking "where did these three rows come
            // from" gets no answer. NULL cannot collide on the unique index,
            // and a deleted response can never be resubmitted under the same
            // id, so deduplication is unaffected.
            $table->foreignId('form_submission_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();

            // pending | blocked | processing | succeeded
            // | failed_safe | uncertain | skipped | cancelled
            $table->string('state')->default('pending');

            $table->unsignedInteger('attempts')->default(0);
            $table->timestamp('claimed_at')->nullable();
            $table->string('claim_token', 64)->nullable();

            // The marker written into the connection's own reference column on
            // every row of this delivery. It is how an ambiguous outcome gets
            // settled by reading the sheet instead of appending again, and how
            // an owner ties a group of rows back to one response.
            $table->string('response_ref', 64);
            $table->index('response_ref');

            // The header fingerprint the delivery was registered against. A
            // column change between registration and the attempt is a real
            // difference, not a detail to paper over.
            $table->string('config_version', 64)->nullable();

            // The response exactly as it was first completed, plus the schema
            // that shaped it. Frozen here so a later edit, a removed field, or
            // a renamed column cannot turn a retry into delivery of different
            // numbers. Cleared once the delivery is settled and the retry
            // window has passed.
            $table->json('payload')->nullable();
            $table->timestamp('payload_cleared_at')->nullable();

            // How many rows this response should become, decided at
            // registration, and how many Google confirmed. A mismatch is the
            // signal that something needs a human.
            $table->unsignedInteger('expected_rows')->nullable();
            $table->unsignedInteger('confirmed_rows')->nullable();

            // sha256 of the canonical attempted batch. Proves that rows found
            // in the sheet correspond to this row's inputs.
            $table->string('request_hash', 64)->nullable();

            $table->string('error_code')->nullable();
            $table->text('error_message')->nullable();

            // Why this will not move on its own, and what a human must do.
            $table->string('review_reason')->nullable();

            $table->timestamp('delivered_at')->nullable();
            $table->timestamps();

            // The whole point of the table.
            $table->unique(
                ['form_integration_id', 'form_submission_id'],
                'sheets_delivery_unique',
            );

            $table->index(['form_integration_id', 'state']);
            $table->index(['state', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sheets_submission_deliveries');
    }
};
