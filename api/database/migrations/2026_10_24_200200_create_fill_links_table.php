<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Personal fill links, and what came back from them to a CRM card.
 *
 * A fill link is one form, sent to one person, already holding what the
 * sender knows about them. The link itself carries nothing but an opaque
 * token: the values the form opens with live here, encrypted, and are handed
 * to the form by POST, so no customer detail ever sits in a URL, a log line
 * or a Referer header. Each field gets a mode for this one person — asked,
 * shown to confirm, shown locked, or not asked at all because it is known.
 *
 * Generic on purpose: Fireberry is the first sender, the external API the
 * second. `external_ref` names the record the answers belong to.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('fill_links', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('token_hash', 64)->unique();

            // created | sent | opened | completed | expired | cancelled
            $table->string('status', 16)->default('created');
            // sms | email | whatsapp_me | copy | qr | self | api
            $table->string('channel', 16);
            $table->boolean('is_test')->default(false);

            $table->string('recipient_name')->nullable();
            // Encrypted at rest.
            $table->text('recipient_phone')->nullable();
            $table->text('recipient_email')->nullable();

            // Encrypted JSON: field id => value, already coerced to the shape
            // the form reads. Purged after completion or expiry.
            $table->text('prefill')->nullable();
            // field id => ask | confirm | lock | hide
            $table->json('field_modes')->nullable();

            // {"partner":"fireberry","object_type":1,"record_id":"…","label":"…"}
            $table->json('external_ref')->nullable();
            $table->string('external_partner', 20)->nullable();
            $table->string('external_record_id', 64)->nullable();
            // The partner connection a link was sent through. Every Fireberry
            // read and action is scoped by it, never by workspace alone: two
            // organizations can be connected to one workspace over time.
            $table->unsignedBigInteger('partner_connection_id')->nullable();

            // Who sent it. A Fireberry sender is an identity, not a Formy user.
            $table->foreignId('sent_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedBigInteger('sent_by_fireberry_identity_id')->nullable();
            $table->string('sent_by_name')->nullable();
            // fireberry | api
            $table->string('source', 16)->default('api');

            $table->timestamp('sent_at')->nullable();
            $table->timestamp('first_opened_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->timestamp('expires_at');
            $table->unsignedSmallInteger('reminder_count')->default(0);
            $table->timestamp('last_reminded_at')->nullable();

            $table->unsignedBigInteger('submission_id')->nullable();
            // Sent while the workspace was entitled to send: such a link
            // always completes, whatever happens to the plan afterwards.
            $table->boolean('entitled_at_send')->default(true);
            $table->timestamp('prefill_purged_at')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'status']);
            $table->index(['external_partner', 'external_record_id']);
            $table->index(['partner_connection_id', 'created_at']);
            $table->index('submission_id');
            $table->index('expires_at');
        });

        Schema::create('fireberry_returns', function (Blueprint $table) {
            $table->id();
            $table->ulid('fill_link_id')->unique();
            $table->foreignId('partner_connection_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('object_type');
            $table->string('record_id', 64);

            // The values the customer gave, keyed by target and field, with
            // the action taken for each (filled, conflict, same, skipped,
            // failed) and who decided a conflict.
            $table->json('targets');

            // pending | claimed | applied | needs_approval | partially_applied | failed
            $table->string('status', 24)->default('pending');
            // in_app | background
            $table->string('mode', 16)->nullable();

            // pending | attached | skipped | failed
            $table->string('file_status', 16)->default('pending');
            $table->string('fb_file_id', 64)->nullable();
            // pending | created | skipped | failed
            $table->string('note_status', 16)->default('pending');
            $table->string('fb_note_id', 64)->nullable();

            $table->string('claim_token_hash', 64)->nullable();
            $table->timestamp('claim_expires_at')->nullable();
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->string('last_error', 255)->nullable();
            $table->timestamp('applied_at')->nullable();
            $table->timestamps();

            $table->index(['partner_connection_id', 'status']);
            $table->index(['object_type', 'record_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fireberry_returns');
        Schema::dropIfExists('fill_links');
    }
};
