<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Remembers which storage warning a workspace has already been sent, so the
 * write-time check and the daily run can both be idempotent.
 *
 * A table rather than the cache, for the reason the signed-document warnings
 * use one: forgetting means mailing every customer their warning again.
 *
 * Keyed per workspace and threshold. Storage is not pooled across an account
 * the way signed documents are, and it has no counting window: a warning
 * stays on record until usage drops back below its threshold (files deleted,
 * or a bigger plan), which removes the row and lets it fire again.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('storage_quota_notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            // Context only: who was told. The workspace is what it is about.
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedSmallInteger('threshold');
            $table->unsignedBigInteger('used_bytes')->default(0);
            $table->unsignedBigInteger('limit_bytes')->default(0);
            $table->timestamps();

            $table->unique(['workspace_id', 'threshold'], 'storage_quota_notifications_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('storage_quota_notifications');
    }
};
