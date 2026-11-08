<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('journey_contexts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('token_hash', 64)->unique();
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            $table->boolean('issued_authenticated')->default(false);
            $table->timestamp('associated_at', 6)->nullable();
            $table->timestamp('expires_at')->index();
            $table->timestamp('closed_at')->nullable();
            $table->string('device', 16)->nullable();
            $table->string('browser', 16)->nullable();
            $table->timestamps(6);
            $table->index(['user_id', 'created_at']);
        });
        Schema::create('journey_sessions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('context_id')->constrained('journey_contexts')->cascadeOnDelete();
            $table->index('context_id');
        });
        Schema::create('journey_visits', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('context_id')->constrained('journey_contexts')->cascadeOnDelete();
            $table->foreignUuid('session_id')->constrained('journey_sessions')->cascadeOnDelete();
            $table->uuid('tab_id');
            $table->foreignId('actor_id')->nullable()->constrained('users')->cascadeOnDelete();
            $table->foreignId('form_id')->nullable()->constrained('forms')->cascadeOnDelete();
            $table->string('surface', 16)->default('site');
            $table->string('path', 160);
            $table->string('route', 100);
            $table->timestamp('started_at', 6)->index();
            $table->timestamp('observed_at', 6);
            $table->unsignedBigInteger('active_ms')->default(0);
            $table->boolean('ended')->default(false);
            $table->string('replay_status', 20)->default('not_recorded');
            $table->timestamps();
            $table->index(['context_id', 'session_id', 'started_at'], 'journey_context_session_time');
            $table->index('session_id');
            $table->index('actor_id');
            $table->index('form_id');
        });
        Schema::create('journey_clicks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('visit_id')->constrained('journey_visits')->cascadeOnDelete();
            $table->timestamp('at', 6);
            $table->string('action', 12);
            $table->index(['visit_id', 'at']);
        });
        Schema::create('journey_replay_segments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('visit_id')->constrained('journey_visits')->cascadeOnDelete();
            $table->unsignedInteger('sequence');
            $table->string('storage_key')->unique();
            $table->string('content_hash', 64);
            $table->unsignedInteger('bytes');
            $table->timestamp('created_at');
            $table->unique(['visit_id', 'sequence']);
        });
        // Durable, non-identifying cleanup receipts survive account/form deletion.
        Schema::create('journey_blob_deletions', function (Blueprint $table) {
            $table->id();
            $table->string('storage_key')->unique();
            $table->timestamp('created_at');
        });
    }

    public function down(): void
    {
        foreach (['journey_blob_deletions', 'journey_replay_segments', 'journey_clicks', 'journey_visits', 'journey_sessions', 'journey_contexts'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
