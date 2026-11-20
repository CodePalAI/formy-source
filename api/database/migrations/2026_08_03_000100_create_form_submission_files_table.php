<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Registry of the storage objects a submission owns.
 *
 * Deleting a submission has to delete its uploads too, but the only record of
 * which files belong to a submission is the submission's own `data` — which is
 * gone the moment the row is deleted, and which no longer references files that
 * an *edit* replaced. That gap silently orphaned files in storage, and orphaned
 * files are exactly what a data-minimisation regime does not forgive.
 *
 * This table records each path as it is written, including paths superseded by
 * a later edit, so the deletion path can enumerate them without reconstructing
 * anything.
 *
 * `path_hash` exists because `path` is TEXT and Postgres cannot build a unique
 * index over an unbounded column; the hash gives a fixed-width uniqueness key.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_submission_files', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_submission_id')
                ->constrained('form_submissions')
                ->cascadeOnDelete();
            $table->text('path');
            $table->char('path_hash', 64);

            // Formy addition: uploads are metered against the workspace storage
            // quota, so the deleter has to know which workspace to credit back
            // once the object is actually gone from the disk. Nullable because
            // the workspace may already have been deleted.
            $table->foreignId('workspace_id')->nullable();

            // Formy addition: submission PDFs live on `config('pdf.disk')`,
            // which is not necessarily the default disk that holds uploads.
            $table->string('disk', 64)->nullable();

            $table->timestamps();

            $table->unique(['form_submission_id', 'path_hash']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_submission_files');
    }
};
