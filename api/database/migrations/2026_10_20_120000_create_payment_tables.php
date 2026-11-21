<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Payments in forms (Cardcom first).
 *
 * - `payment_connections`: a workspace's credentials for one terminal of its
 *   own payment provider. Encrypted, never serialized to the browser.
 * - `form_payments`: one per response that owes money, with the amount Formy
 *   computed on the server. Outlives the response, so the money trail stays
 *   auditable after a response is deleted.
 * - `payment_attempts`: one per hosted payment page Formy asked the provider
 *   for. A response is paid only once an attempt has been verified with the
 *   provider directly.
 *
 * No card number, expiry, CVV or ID number is stored anywhere. Card last 4 and
 * brand are, because the owner needs them to match a payment to a statement.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('payment_connections', function (Blueprint $table) {
            $table->id();
            $table->uuid('public_id')->unique();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('provider', 32);
            $table->string('label', 120);

            // The terminal number. Not a secret: it is printed on receipts.
            $table->string('account_identifier', 32);

            // Encrypted at rest (`encrypted:array` cast): the API name, and in
            // a later milestone the API password that refunds need.
            $table->text('credentials')->nullable();
            // HMAC of provider, terminal and API name under the app key, to
            // recognise "the same credentials" without decrypting. Never shown.
            $table->char('credentials_fingerprint', 64)->nullable();
            $table->unsignedInteger('credentials_version')->default(1);

            // `live`, or `test` for a shared public test terminal.
            $table->string('environment', 8)->default('live');
            // pending | verified | invalid | revoked
            $table->string('status', 16)->default('pending');

            $table->timestamp('last_checked_at')->nullable();
            $table->string('last_error_code', 32)->nullable();
            $table->timestamp('invalid_since')->nullable();

            // `manual` (typed in), later `partner_link` / `partner_api`.
            $table->string('onboarding_source', 16)->default('manual');
            $table->string('external_account_ref', 64)->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamp('revoked_at')->nullable();
            $table->timestamp('credentials_purged_at')->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'status']);
            $table->index(['status', 'revoked_at']);
        });

        // One live row per terminal per workspace. Partial, so a removed row
        // never blocks connecting the same terminal again.
        DB::statement(
            'CREATE UNIQUE INDEX payment_connections_workspace_terminal_unique '
            .'ON payment_connections (workspace_id, provider, account_identifier) '
            .'WHERE deleted_at IS NULL'
        );

        Schema::create('form_payments', function (Blueprint $table) {
            $table->id();
            $table->uuid('public_id')->unique();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_submission_id')->nullable()->unique()
                ->constrained('form_submissions')->nullOnDelete();
            $table->foreignId('payment_connection_id')->nullable()
                ->constrained('payment_connections')->nullOnDelete();
            $table->string('provider', 32);

            // `respondent` now; `signer` once a later signer can be the payer.
            $table->string('payer_role', 16)->default('respondent');
            // awaiting_payment | paid | expired | cancelled | needs_review
            $table->string('status', 20)->default('awaiting_payment');
            $table->string('review_reason', 32)->nullable();

            // Computed on the server from the form and the answers; never
            // taken from the browser.
            $table->unsignedBigInteger('amount_minor');
            $table->char('currency', 3)->default('ILS');
            $table->unsignedTinyInteger('max_installments')->default(1);
            $table->string('product_name', 250);
            // `none` or `provider` (the provider issues the receipt).
            $table->string('document_mode', 10)->default('none');
            // fixed | option_prices | computed
            $table->string('amount_source', 16);
            // The field ids and values the amount came from, so an owner can
            // see why a response owes what it owes.
            $table->json('amount_inputs')->nullable();

            // The respondent's way back to pay. Only the hash is looked up;
            // the encrypted token lets the owner copy the link again.
            $table->char('resume_token_hash', 64)->unique();
            $table->text('resume_token')->nullable();
            $table->timestamp('resume_expires_at');

            $table->timestamp('paid_at')->nullable();
            $table->unsignedBigInteger('paid_attempt_id')->nullable();

            // The exactly-once guard: set in the same transaction that claims
            // the right to send the response's notifications and deliveries.
            $table->timestamp('completion_dispatched_at')->nullable();

            $table->timestamp('cancelled_at')->nullable();
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('expired_at')->nullable();

            $table->boolean('test_mode')->default(false);
            $table->timestamps();

            $table->index(['form_id', 'status']);
            $table->index(['status', 'resume_expires_at']);
            $table->index(['workspace_id', 'status']);
        });

        Schema::create('payment_attempts', function (Blueprint $table) {
            $table->id();
            // Random, sent to the provider as the value it echoes back
            // (Cardcom's ReturnValue). Not a secret; the webhook token is.
            $table->string('public_id', 40)->unique();
            $table->foreignId('form_payment_id')->constrained('form_payments')->cascadeOnDelete();
            $table->foreignId('payment_connection_id')->nullable()
                ->constrained('payment_connections')->nullOnDelete();
            $table->string('provider', 32);
            // Cardcom's LowProfileId.
            $table->string('provider_session_id', 64)->nullable()->unique();
            // Only the hash of the per-attempt webhook URL secret.
            $table->char('webhook_token_hash', 64)->unique();

            // creating | open | paid | declined | cancelled | expired | error
            // | amount_mismatch | duplicate_paid
            $table->string('status', 20)->default('creating');

            // What Formy asked the provider for.
            $table->unsignedBigInteger('amount_minor');
            $table->char('currency', 3)->default('ILS');
            $table->unsignedTinyInteger('max_installments')->default(1);
            $table->timestamp('expires_at');

            $table->timestamp('next_verification_at')->nullable();
            $table->unsignedInteger('verification_count')->default(0);
            $table->timestamp('last_verified_at')->nullable();
            $table->string('last_provider_code', 16)->nullable();
            $table->string('last_provider_message', 255)->nullable();

            $table->timestamp('webhook_received_at')->nullable();
            $table->unsignedInteger('webhook_count')->default(0);

            // The verified result, as the provider reported it.
            $table->string('transaction_id', 32)->nullable();
            $table->string('approval_number', 32)->nullable();
            $table->unsignedBigInteger('paid_amount_minor')->nullable();
            $table->unsignedSmallInteger('coin_id')->nullable();
            $table->unsignedTinyInteger('installments')->nullable();
            $table->unsignedBigInteger('first_payment_minor')->nullable();
            $table->unsignedBigInteger('const_payment_minor')->nullable();
            $table->string('card_last4', 4)->nullable();
            $table->string('card_brand', 32)->nullable();
            $table->string('card_issuer', 32)->nullable();
            $table->boolean('is_foreign_card')->nullable();
            $table->string('document_type', 40)->nullable();
            $table->string('document_number', 40)->nullable();
            $table->text('document_url')->nullable();
            $table->string('provider_operation', 32)->nullable();
            $table->timestamp('verified_at')->nullable();
            // Facts worth an owner's attention on an otherwise good payment,
            // e.g. more installments than the form allowed.
            $table->json('flags')->nullable();

            $table->boolean('test_mode')->default(false);
            $table->timestamps();

            $table->index(['status', 'next_verification_at']);
            $table->index(['form_payment_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_attempts');
        Schema::dropIfExists('form_payments');
        DB::statement('DROP INDEX IF EXISTS payment_connections_workspace_terminal_unique');
        Schema::dropIfExists('payment_connections');
    }
};
