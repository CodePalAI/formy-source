<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_verification_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->uuid('attempt_id')->index();
            $table->string('event_type', 40)->index();
            $table->string('source', 40)->nullable()->index();
            $table->unsignedSmallInteger('send_count')->nullable();
            $table->string('provider', 40)->nullable();
            $table->string('provider_message_id')->nullable()->index();
            $table->string('dedupe_key')->nullable()->unique();
            $table->json('metadata')->nullable();
            $table->timestamp('occurred_at')->index();

            $table->index(['user_id', 'event_type', 'occurred_at']);
            $table->index(['user_id', 'attempt_id', 'event_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_verification_events');
    }
};
