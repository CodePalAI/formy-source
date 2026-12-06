<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Batch fill: a saved list per form, and the runs that turn ticked rows into
 * ordinary responses.
 *
 * A run creates responses, it does not invent a kind of response. Each row
 * becomes a submission through the same pipeline a respondent's answer takes,
 * so these tables only hold what a submission cannot answer: who is on the
 * roster, which rows a run covers, and how far it got.
 *
 * Every table hangs off the form with a cascade, so permanently deleting a
 * form or its workspace removes the roster with it. Rows are personal data
 * the owner typed in on purpose; nothing here outlives the form they belong to.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('batch_fill_lists', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            // One list per form. A second list would only ever be a copy that
            // drifted from the first.
            $table->foreignId('form_id')->unique()->constrained()->cascadeOnDelete();
            // Ordered field ids: which of the form's fields differ per row.
            $table->json('columns');
            // Optimistic concurrency. Every save names the version it edited,
            // and a stale one is refused rather than silently merged: two
            // treasurers saving the same roster must see each other's work.
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('batch_fill_rows', function (Blueprint $table) {
            $table->id();
            $table->foreignId('list_id')->constrained('batch_fill_lists')->cascadeOnDelete();
            // The row's identity across saves. A run, a response's provenance
            // and the row's "last response" all point here, and an undo that
            // brings a deleted row back brings its history back with it.
            $table->uuid('key');
            $table->unsignedInteger('position');
            // Field id => value, for the list's columns only.
            $table->json('values');
            // manual | paste | csv | contacts | ai
            $table->string('source', 16)->default('manual');
            $table->foreignId('contact_id')->nullable()->constrained('contacts')->nullOnDelete();
            $table->timestamps();

            $table->unique(['list_id', 'key']);
            $table->index(['list_id', 'position']);
        });

        Schema::create('batch_fill_runs', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->foreignId('list_id')->nullable()->constrained('batch_fill_lists')->nullOnDelete();
            // Set to the form's id while the run is queued, running or paused,
            // and cleared when it ends. Unique, so a form holds at most one
            // active run on every database without a partial index.
            $table->unsignedBigInteger('active_form_id')->nullable()->unique();
            // The client's key for "this confirmation". A double click, a
            // retried request or a reload that posts again finds the run the
            // first one made instead of making a second.
            $table->uuid('idempotency_key');
            // The form definition the owner reviewed. A run never creates a
            // response against a form that changed under it.
            $table->unsignedInteger('form_revision');
            // queued | running | paused | completed | cancelled
            $table->string('status', 16)->default('queued');
            // invite_cap | form_changed | form_ineligible | plan | not_allowed | capacity
            $table->string('pause_reason', 32)->nullable();
            $table->timestamp('resume_at')->nullable();
            // What the owner set for every row. Kept for next month's
            // suggestions, never copied into a later run silently.
            $table->json('shared_values')->nullable();
            // Which outgoing messages this run sends, and what was acknowledged.
            $table->json('options')->nullable();
            $table->unsignedInteger('total')->default(0);
            $table->unsignedInteger('created_count')->default(0);
            $table->unsignedInteger('failed_count')->default(0);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            // Whoever continued or retried the run last, when not its creator:
            // the rows created from then on are theirs. A run paused because
            // its creator lost access is continued by someone who has it.
            $table->foreignId('acting_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('heartbeat_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();

            $table->unique(['form_id', 'idempotency_key']);
            $table->index(['form_id', 'created_at']);
            $table->index(['status', 'finished_at']);
        });

        Schema::create('batch_fill_run_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('run_id')->constrained('batch_fill_runs')->cascadeOnDelete();
            // The run's order, which is the list's order. Numbers follow it.
            $table->unsignedInteger('position');
            $table->uuid('row_key');
            // The row's answers for this run: its list values, the shared
            // values, and any one-off override. Dropped the moment the
            // response exists, since the response is then the record.
            $table->json('values')->nullable();
            // Field ids the owner changed for this row only, for display.
            $table->json('overridden')->nullable();
            // pending | created | failed | skipped
            $table->string('status', 16)->default('pending');
            $table->foreignId('submission_id')->nullable()->constrained('form_submissions')->nullOnDelete();
            // The running number exactly as the pipeline stored it.
            $table->string('submission_number', 64)->nullable();
            $table->json('errors')->nullable();
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();

            $table->unique(['run_id', 'position']);
            $table->index(['run_id', 'status']);
            $table->index('row_key');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('batch_fill_run_items');
        Schema::dropIfExists('batch_fill_runs');
        Schema::dropIfExists('batch_fill_rows');
        Schema::dropIfExists('batch_fill_lists');
    }
};
