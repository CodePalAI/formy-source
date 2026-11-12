<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Annual report (דוח שנתי) remote signing: one row per report a representative
 * sent to a client, and the append-only, hash-chained log of everything that
 * happened to it.
 *
 * Each request owns a dedicated form (the uploaded report plus one signature
 * field), so the response, the PDF, the certificate, verification and the
 * signing archive are the ordinary ones. What this table adds is what the
 * form cannot hold: the client's contact details as the representative gave
 * them, the representative's attestation, the link (stored as a hash only),
 * the pre-agreed code (hash only), the server-captured creation and sending
 * context, and the state of the signing.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('annual_report_requests', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_id')->unique()->constrained()->cascadeOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();

            $table->string('client_name', 120);
            $table->string('client_email', 254);
            // E.164, as parsed on the server. Never shown in full to the signer.
            $table->string('client_phone', 32)->nullable();
            $table->unsignedSmallInteger('tax_year')->nullable();

            // email | sms: where the invitation and the one-time code go.
            $table->string('delivery_channel', 10)->default('email');
            // otp | passcode | otp_and_passcode
            $table->string('identity_method', 20)->default('otp');
            // A slow hash of the normalised pre-agreed code; the code itself is
            // never stored.
            $table->string('passcode_hash')->nullable();
            $table->string('passcode_hint', 160)->nullable();
            $table->unsignedSmallInteger('passcode_failures')->default(0);
            $table->timestamp('locked_until')->nullable();

            // SHA-256 of the current link token. A resend replaces it.
            $table->string('token_hash', 64)->unique();
            $table->timestamp('token_issued_at')->nullable();
            $table->timestamp('expires_at')->nullable();

            // sent | opened | verified | signed | cancelled
            $table->string('status', 20)->default('sent');

            $table->string('source_sha256', 64);
            $table->unsignedBigInteger('source_byte_length');
            $table->unsignedSmallInteger('source_page_count');
            $table->string('source_file_name', 200);

            // The representative's initial-identification attestation (2.2.2).
            $table->json('attestation');

            // Captured from the representative's request on the server, never
            // from anything the client sent.
            $table->string('created_ip', 45)->nullable();
            $table->string('created_user_agent', 500)->nullable();
            $table->timestamp('sent_at')->nullable();
            // Who sent the current link — the creator, or a colleague who sent
            // it again — named as they were at that moment, so the sender in
            // the signing path always matches the sender's IP beside it.
            $table->json('sent_by')->nullable();
            $table->string('sent_ip', 45)->nullable();
            $table->string('sent_user_agent', 500)->nullable();

            $table->timestamp('first_opened_at')->nullable();
            $table->timestamp('verified_at')->nullable();
            $table->json('identity_verification')->nullable();
            $table->json('read_confirmation')->nullable();

            $table->timestamp('signed_at')->nullable();
            $table->foreignId('form_submission_id')->nullable()->constrained('form_submissions')->nullOnDelete();
            $table->timestamp('cancelled_at')->nullable();
            $table->json('copies')->nullable();

            // The tip of the event log, maintained under the row lock that
            // serialises appends.
            $table->unsignedInteger('event_count')->default(0);
            $table->string('chain_tip', 64)->nullable();

            $table->timestamps();

            $table->index(['workspace_id', 'status']);
            $table->index(['workspace_id', 'created_at']);
        });

        Schema::create('annual_report_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('annual_report_request_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('seq');
            $table->string('type', 64);
            // representative | signer | system
            $table->string('actor', 20);
            $table->unsignedBigInteger('actor_user_id')->nullable();
            // The canonical server instant that is hashed, kept as text so the
            // chain re-derives byte for byte on every database driver.
            $table->string('occurred_at', 32);
            $table->string('ip', 45)->nullable();
            $table->string('user_agent', 500)->nullable();
            $table->json('meta')->nullable();
            $table->string('prev_hash', 64);
            $table->string('hash', 64);
            $table->string('mac_key_id', 80);
            $table->string('mac', 64);
            $table->timestamp('created_at')->nullable();

            $table->unique(['annual_report_request_id', 'seq']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('annual_report_events');
        Schema::dropIfExists('annual_report_requests');
    }
};
