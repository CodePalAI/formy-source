<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Connecting Morning by approval (Morning Partners API).
 *
 * Additive only: every column is nullable or defaulted, so code from before
 * this migration keeps working against the new schema and this one can roll
 * out ahead of it.
 *
 * - An approval request now records the Morning login email it was sent to,
 *   why it failed, when it was cancelled, and which broken connection it is
 *   meant to replace. The callback token itself is still stored only as a
 *   hash (`state_hash`).
 * - A connection records the non-secret identity Morning reports for the
 *   approving user (a masked user id and the login email), and whether Formy
 *   asked Morning to remove the connection when it was disconnected.
 * - An issuance records what Morning said about the Tax Authority allocation
 *   number of a tax invoice.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('morning_partner_connection_attempts', function (Blueprint $table) {
            $table->string('email')->nullable();
            $table->string('last_error_code')->nullable();
            $table->timestamp('last_error_at')->nullable();
            $table->timestamp('request_sent_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('reconnect_connection_id')->nullable()
                ->constrained('morning_connections')->nullOnDelete();
            $table->unsignedInteger('callback_count')->default(0);
            $table->timestamp('last_callback_at')->nullable();

            $table->index(['workspace_id', 'email', 'environment', 'status'], 'morning_partner_attempts_lookup');
        });

        Schema::table('morning_connections', function (Blueprint $table) {
            // Morning's masked id for the user who approved, and their login
            // email. Neither is a secret; both are what "the same Morning
            // account" means when deciding whether a disconnect may ask Morning
            // to remove the connection.
            $table->string('morning_user_id')->nullable();
            $table->string('morning_email')->nullable();

            // The approval request that delivered this key. One approval can
            // deliver more than one key (Morning may create one per business),
            // and only the first is the request's own `morning_connection_id`.
            $table->foreignId('partner_attempt_id')->nullable()
                ->constrained('morning_partner_connection_attempts')->nullOnDelete();

            // pending | disconnected | already_disconnected | kept_shared |
            // failed | not_applicable — set only on disconnect.
            $table->string('provider_disconnect')->nullable();
            $table->timestamp('provider_disconnected_at')->nullable();

            $table->index(['environment', 'morning_user_id'], 'morning_connections_partner_user');
            $table->index(['environment', 'morning_email'], 'morning_connections_partner_email');
        });

        Schema::table('morning_document_issuances', function (Blueprint $table) {
            $table->boolean('tax_authority_initiated')->nullable();
            $table->integer('tax_authority_last_error')->nullable();
            $table->string('allocation_number', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('morning_document_issuances', function (Blueprint $table) {
            $table->dropColumn(['tax_authority_initiated', 'tax_authority_last_error', 'allocation_number']);
        });

        Schema::table('morning_connections', function (Blueprint $table) {
            $table->dropIndex('morning_connections_partner_user');
            $table->dropIndex('morning_connections_partner_email');
            $table->dropConstrainedForeignId('partner_attempt_id');
            $table->dropColumn(['morning_user_id', 'morning_email', 'provider_disconnect', 'provider_disconnected_at']);
        });

        Schema::table('morning_partner_connection_attempts', function (Blueprint $table) {
            $table->dropIndex('morning_partner_attempts_lookup');
            $table->dropConstrainedForeignId('cancelled_by');
            $table->dropConstrainedForeignId('reconnect_connection_id');
            $table->dropColumn(['email', 'last_error_code', 'last_error_at', 'request_sent_at', 'cancelled_at', 'callback_count', 'last_callback_at']);
        });
    }
};
