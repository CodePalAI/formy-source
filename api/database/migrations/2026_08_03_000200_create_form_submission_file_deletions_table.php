<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Durable queue of storage objects awaiting deletion.
 *
 * Deleting the database row and deleting the object are two different systems,
 * and only one of them is transactional. If the object store is unreachable at
 * the moment a submission is purged, a fire-and-forget delete would leave the
 * file behind forever with nothing left pointing at it — the submission row is
 * already gone. Staging the intent first makes the deletion durable and
 * retryable: the row survives until the object is confirmed gone.
 *
 * `next_attempt_at` doubles as the claim lease. A worker moves it into the
 * future to take ownership, so a crashed worker's rows become claimable again
 * once the lease expires rather than being lost.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_submission_file_deletions', function (Blueprint $table) {
            $table->id();
            $table->text('path');

            // Formy addition: the object may live on the uploads disk or on the
            // separate PDF disk, so the path alone is not enough to find it.
            $table->string('disk', 64)->nullable();

            // Formy addition: quota accounting. The bytes are only credited
            // back once the object is confirmed deleted, so a failed deletion
            // never inflates a workspace's free space.
            $table->foreignId('workspace_id')->nullable();

            $table->unsignedInteger('attempts')->default(0);
            $table->text('last_error')->nullable();
            $table->timestamp('next_attempt_at')->useCurrent();
            $table->timestamps();

            $table->index(['next_attempt_at', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_submission_file_deletions');
    }
};
