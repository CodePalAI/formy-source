<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Formy's permission to message its own account holder.
 *
 * Separate from `messaging_consents`, which records that a *workspace* may
 * message one of its recipients. This is the platform talking to the person
 * who opened the account, so it is keyed by user and purpose rather than by
 * workspace, and it keeps the notice version the person was actually shown.
 *
 * `recipient_hash` is the same HMAC as RecipientConsent::fingerprint(), so a
 * row can be matched against the delivery ledger and the shared opt-out list
 * without storing the number a second time. A changed number revokes the row
 * for the old one rather than editing it.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('account_messaging_consents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('channel', 20);
            $table->string('purpose', 40);
            $table->char('recipient_hash', 64);
            $table->string('notice_version', 40);
            $table->string('source', 20);
            $table->string('ip', 45)->nullable();
            $table->string('user_agent', 500)->nullable();
            $table->timestamp('granted_at');
            $table->timestamp('revoked_at')->nullable();
            $table->string('revoked_reason', 40)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'purpose', 'channel'], 'account_messaging_consents_user_purpose');
            $table->index(['recipient_hash', 'channel'], 'account_messaging_consents_recipient');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('account_messaging_consents');
    }
};
