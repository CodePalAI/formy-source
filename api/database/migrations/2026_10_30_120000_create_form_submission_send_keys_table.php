<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One row per public send key: the browser names each response it sends, and
 * a send repeated after a lost reply (no answer from the server, a timeout, a
 * dropped connection) finds the response its first try stored instead of
 * storing a second one. See "Repeated sends" in
 * docs/development/submission-revisions.mdx.
 *
 * A new table, so nothing a request reads is rewritten. The two foreign keys
 * briefly lock `forms` and `form_submissions` against writes while they are
 * added. Everything runs in the migration's one transaction, whose lock wait
 * gives up after five seconds rather than queueing every submission behind
 * it; a run that gives up leaves nothing behind and can simply be retried.
 * Rows live for seven days (`forms:prune-send-keys`).
 */
return new class () extends Migration {
    public function up(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::create('form_submission_send_keys', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->uuid('send_key');
            $table->foreignId('form_submission_id')->nullable()->constrained()->nullOnDelete();
            // The send matched a record by its values (database_fields_update).
            $table->boolean('matched')->default(false);
            // The highest try of this send the server has seen.
            $table->unsignedInteger('attempt');
            // An edit: the response revision the respondent edited.
            $table->unsignedBigInteger('base_revision')->nullable();
            // The response revision this send's last write left behind.
            $table->unsignedBigInteger('result_revision')->nullable();
            $table->timestamps();

            $table->unique(['form_id', 'send_key']);
            // Deleting a response clears its keys through this index.
            $table->index('form_submission_id');
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_submission_send_keys');
    }
};
