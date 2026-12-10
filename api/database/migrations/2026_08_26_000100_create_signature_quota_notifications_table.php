<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Remembers which signature-balance warning has already been sent, so the
 * daily job can be idempotent.
 *
 * A table rather than the cache. The cache is `file` in development and can be
 * flushed by an ordinary deploy, and the failure mode of forgetting is mailing
 * every customer their balance warning a second time — the exact thing that
 * turns a useful alert into one people filter away.
 *
 * The unique key is (user, threshold, window_start): quota is pooled per
 * billing account, so the notification belongs to the account owner rather
 * than to any one workspace, and each new counting window legitimately earns a
 * fresh warning at each threshold.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('signature_quota_notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Context only — which workspace was used to compute the figures.
            // Nullable and null-on-delete because the account, not this
            // workspace, is what the notification is about.
            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedSmallInteger('threshold');
            $table->timestamp('window_start');
            $table->unsignedInteger('used')->default(0);
            $table->unsignedInteger('allowance')->default(0);
            $table->timestamps();

            $table->unique(
                ['user_id', 'threshold', 'window_start'],
                'signature_quota_notifications_unique'
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('signature_quota_notifications');
    }
};
