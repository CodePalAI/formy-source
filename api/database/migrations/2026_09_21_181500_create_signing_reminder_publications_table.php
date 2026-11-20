<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('signing_reminder_publications', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->uuid('batch_uuid')->index();
            // Immutable origin survives target deletion and never retargets a charge.
            $table->unsignedBigInteger('actor_id');
            $table->unsignedBigInteger('actor_security_revision');
            $table->unsignedBigInteger('workspace_id');
            $table->unsignedBigInteger('form_id');
            $table->unsignedBigInteger('submission_id');
            $table->unsignedBigInteger('participant_id');
            $table->unsignedBigInteger('form_revision');
            $table->unsignedBigInteger('submission_revision');
            $table->unsignedInteger('signing_revision');
            $table->unsignedInteger('routing_order');
            $table->string('channel', 20);
            $table->char('recipient_binding', 64);
            $table->char('token_hash', 64);
            $table->timestamp('expires_at');
            $table->char('renderer_fingerprint', 64);
            $table->longText('authority');
            $table->longText('envelope')->nullable();
            $table->string('state', 24)->default('pending');
            $table->uuid('claim_token')->nullable();
            $table->timestamp('claimed_at')->nullable();
            $table->timestamp('claim_expires_at')->nullable();
            $table->timestamp('attempt_started_at')->nullable();
            $table->string('provider', 40)->nullable();
            $table->char('provider_binding', 64)->nullable();
            $table->foreignId('email_message_id')->nullable()->unique()
                ->constrained('email_messages')->nullOnDelete();
            $table->uuid('messaging_delivery_uuid')->nullable()->unique();
            $table->foreign('messaging_delivery_uuid', 'signing_reminder_delivery_fk')
                ->references('uuid')->on('messaging_deliveries')->nullOnDelete();
            $table->json('credit_receipt')->nullable();
            $table->timestamp('credit_refunded_at')->nullable();
            $table->json('outcome')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->unique(['batch_uuid', 'participant_id', 'channel'], 'signing_reminder_batch_channel');
            $table->unique(['participant_id', 'token_hash', 'channel'], 'signing_reminder_token_channel');
            $table->index(['state', 'created_at'], 'signing_reminder_pending');
            $table->index(['state', 'claim_expires_at'], 'signing_reminder_claim');
            $table->index(['state', 'expires_at'], 'signing_reminder_expiry');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('signing_reminder_publications');
    }
};
