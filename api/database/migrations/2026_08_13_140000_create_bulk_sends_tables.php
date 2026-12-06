<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Sending one document to many people at once.
 *
 * Modelled as a batch of ordinary submissions rather than a new kind of
 * document: each recipient gets their own submission, their own signing chain
 * and their own evidence record, exactly as if they had been sent the form
 * individually. Anything else would fork the signing machinery and leave bulk
 * recipients with second-class evidence.
 *
 * The batch row exists for the things a per-recipient row cannot answer: did
 * this send fit the workspace's quota before it started, how far has it got,
 * and which recipients failed.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('bulk_sends', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();

            $table->string('name')->nullable();

            // draft | queued | sending | completed | failed | cancelled
            $table->string('status', 20)->default('draft');

            // Reserved up front, not counted as it goes. A batch that dies
            // half-way leaves some recipients legally committed to a document
            // the rest can never receive, which is worse than refusing to
            // start — the same reasoning that makes a signing chain reserve
            // its whole cost at initiation.
            $table->unsignedInteger('signature_cost')->default(0);

            $table->unsignedInteger('total_recipients')->default(0);
            $table->unsignedInteger('sent_count')->default(0);
            $table->unsignedInteger('failed_count')->default(0);

            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->text('failure_reason')->nullable();

            $table->timestamps();

            $table->index(['workspace_id', 'status']);
        });

        Schema::create('bulk_send_recipients', function (Blueprint $table) {
            $table->id();
            $table->foreignId('bulk_send_id')->constrained()->cascadeOnDelete();

            // Nullable: the row exists before the submission does, and must
            // survive a failure so the owner can see who did not receive it.
            $table->foreignId('form_submission_id')->nullable()
                ->constrained('form_submissions')->nullOnDelete();

            $table->foreignId('contact_id')->nullable()
                ->constrained('contacts')->nullOnDelete();

            // Copied rather than joined. A contact edited or deleted after the
            // send must not change what this batch says it delivered, for the
            // same reason participants snapshot their recipient.
            $table->string('email');
            $table->string('name')->nullable();
            $table->string('phone', 32)->nullable();

            // pending | sent | failed | skipped
            $table->string('status', 20)->default('pending');
            $table->text('error')->nullable();
            $table->timestamp('sent_at')->nullable();

            $table->timestamps();

            $table->index(['bulk_send_id', 'status']);

            // One row per address per batch. Sending the same person the same
            // contract twice from one action is never intended, and duplicate
            // rows in the source list are common.
            $table->unique(['bulk_send_id', 'email']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('bulk_send_recipients');
        Schema::dropIfExists('bulk_sends');
    }
};
