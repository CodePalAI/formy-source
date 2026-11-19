<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per WhatsApp welcome: queued, sent, skipped (and why) or failed.
 *
 * `user_id` is unique, so an account is welcomed once, ever, whatever happens
 * to its number afterwards. Test sends from the admin screen are rows too
 * (`kind = test`, no account) so they show in the same log; nulls do not
 * collide on the unique index.
 *
 * Delivered and read are not copied here: they arrive on the delivery ledger
 * from Meta's callbacks and are read through `messaging_delivery_id`. The
 * number itself is never stored, only the masked form for the log and the
 * same HMAC the ledger and the opt-out list use.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('whatsapp_welcome_sends', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('kind', 10)->default('welcome');
            $table->foreignId('user_id')->nullable()->unique()->constrained()->nullOnDelete();
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->char('recipient_hash', 64);
            $table->string('recipient_masked', 20);
            $table->string('source', 20)->nullable();
            $table->foreignId('rule_id')->nullable()->constrained('whatsapp_welcome_rules')->nullOnDelete();
            $table->string('intent', 20);
            $table->string('template_slug', 160)->nullable();
            $table->string('status', 20)->default('pending');
            $table->string('skip_reason', 40)->nullable();
            $table->foreignId('messaging_delivery_id')->nullable()->constrained('messaging_deliveries')->nullOnDelete();
            $table->string('error_code', 64)->nullable();
            $table->unsignedSmallInteger('attempts')->default(0);
            // Meta's per-recipient frequency limit (131049) earns one more try
            // a day later. Kept apart from error_code, which a later accepted
            // send clears, so the second limit ends it instead of looping.
            $table->timestamp('frequency_retried_at')->nullable();
            $table->timestamp('due_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();

            $table->index(['status', 'due_at']);
            $table->index(['recipient_hash', 'created_at']);
            $table->index(['created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('whatsapp_welcome_sends');
    }
};
