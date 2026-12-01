<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('messaging_consents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('channel', 20);
            $table->char('recipient_hash', 64);
            $table->string('source', 200);
            $table->timestamp('granted_at');
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
            $table->unique(['workspace_id', 'channel', 'recipient_hash'], 'messaging_consent_recipient');
        });

        Schema::create('messaging_suppressions', function (Blueprint $table) {
            $table->id();
            $table->string('channel', 20);
            $table->char('recipient_hash', 64);
            $table->timestamp('last_opt_out_at')->nullable();
            $table->timestamp('cleared_at')->nullable();
            $table->timestamps();
            $table->unique(['channel', 'recipient_hash'], 'messaging_suppression_recipient');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('messaging_suppressions');
        Schema::dropIfExists('messaging_consents');
    }
};
