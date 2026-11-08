<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('messaging_deliveries', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('participant_id')->nullable()
                ->constrained('form_submission_participants')->nullOnDelete();
            $table->foreignId('form_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('submission_id')->nullable()
                ->constrained('form_submissions')->nullOnDelete();
            $table->string('provider', 40);
            $table->string('channel', 20);
            $table->string('purpose', 40);
            $table->string('recipient_masked', 20);
            $table->char('recipient_hash', 64);
            $table->string('waba_id', 64)->nullable();
            $table->string('sender_phone_number_id', 64)->nullable();
            $table->string('provider_message_id', 512)->nullable();
            $table->char('provider_message_key', 64)->nullable()->unique();
            $table->string('status', 20)->default('pending');
            $table->string('result_status', 20)->nullable();
            $table->string('error_code', 64)->nullable();
            $table->timestamp('accepted_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('delivered_at')->nullable();
            $table->timestamp('read_at')->nullable();
            $table->timestamp('failed_at')->nullable();
            $table->timestamp('status_at')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'created_at']);
            $table->index(['participant_id', 'created_at']);
        });

        Schema::create('messaging_delivery_events', function (Blueprint $table) {
            $table->id();
            $table->char('event_key', 64)->unique();
            $table->foreignId('delivery_id')->nullable()
                ->constrained('messaging_deliveries')->nullOnDelete();
            $table->string('provider', 40);
            $table->string('waba_id', 64);
            $table->string('sender_phone_number_id', 64);
            $table->string('provider_message_id', 512);
            $table->char('recipient_hash', 64);
            $table->uuid('correlation_uuid')->nullable()->index();
            $table->string('status', 20);
            $table->timestamp('occurred_at');
            $table->string('error_code', 20)->nullable();
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();

            $table->index(
                ['provider', 'sender_phone_number_id', 'provider_message_id'],
                'messaging_event_provider_message'
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('messaging_delivery_events');
        Schema::dropIfExists('messaging_deliveries');
    }
};
