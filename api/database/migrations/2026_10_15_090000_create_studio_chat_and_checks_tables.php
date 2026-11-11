<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio v2: library checks (saved questions with a count) and the
 * chat that asks questions and starts changes. Additive only.
 *
 * A check stores the query it counts with, in the studio's small query
 * language, next to the kind and params the client shows. A chat message
 * keeps what the assistant answered and, for the record, how: model, prompt
 * hash, tool calls, plan hash, latency and tokens.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('studio_checks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('slug', 64)->nullable();
            $table->string('kind', 32);
            $table->jsonb('params');
            $table->jsonb('query');
            $table->string('signature', 64);
            $table->string('label_he', 200);
            $table->string('description_he', 500)->nullable();
            $table->boolean('is_default')->default(false);
            $table->string('severity', 8)->default('info');
            $table->unsignedInteger('position')->default(0);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->uuid('source_message_id')->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->unique(['workspace_id', 'signature']);
            $table->index(['workspace_id', 'deleted_at', 'position']);
        });

        Schema::create('studio_conversations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('title_he', 200)->nullable();
            $table->string('last_kind', 16)->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'updated_at']);
        });

        Schema::create('studio_chat_messages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('conversation_id');
            $table->foreign('conversation_id')->references('id')->on('studio_conversations')->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('role', 16);
            $table->string('kind', 16)->nullable();
            // An assistant turn is worked on in the background: thinking → done | failed.
            $table->string('status', 16)->default('done');
            $table->jsonb('steps')->nullable();
            $table->string('error_he', 500)->nullable();
            $table->text('text');
            $table->jsonb('payload')->nullable();
            $table->uuid('run_id')->nullable();
            $table->jsonb('trace')->nullable();
            $table->timestamps();

            $table->index(['conversation_id', 'created_at']);
            $table->index(['workspace_id', 'run_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('studio_chat_messages');
        Schema::dropIfExists('studio_conversations');
        Schema::dropIfExists('studio_checks');
    }
};
