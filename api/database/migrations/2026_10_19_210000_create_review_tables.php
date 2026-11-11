<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * "עין שנייה" (proposal review): a back office drops signed insurance
 * proposals and gets a verdict, every problem pinned to its page, and a
 * message for the agent.
 *
 * Additive only — two new tables — and reachable only from workspaces on
 * the `review:access` allowlist. Everything here is health and identity data:
 * every row carries `expires_at` (config `review.retention_days`) and
 * `review:purge` deletes rows and files past it; a person can delete sooner.
 * ID numbers are never stored in clear: people carry a masked form and a
 * keyed hash (for search), and card numbers are never stored at all.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('review_documents', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('status', 16)->default('queued');
            $table->string('stage', 24)->nullable();
            $table->jsonb('progress')->nullable();
            $table->string('filename', 255);
            $table->unsignedBigInteger('size')->default(0);
            $table->char('sha256', 64);
            $table->string('storage_path', 1024)->nullable();
            $table->unsignedInteger('page_count')->nullable();
            $table->jsonb('pages')->nullable();
            $table->jsonb('form')->nullable();
            $table->jsonb('people')->nullable();
            $table->jsonb('agent')->nullable();
            $table->string('verdict', 16)->nullable();
            $table->jsonb('counts')->nullable();
            $table->text('summary_he')->nullable();
            $table->text('agent_message_he')->nullable();
            // Set once staff edit the message: from then on it is theirs, and dismissing a finding no longer rewrites it.
            $table->timestamp('agent_message_edited_at')->nullable();
            $table->jsonb('checks')->nullable();
            $table->jsonb('comparison')->nullable();
            $table->jsonb('usage')->nullable();
            $table->string('error_code', 64)->nullable();
            $table->string('error_message_he', 1000)->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->uuid('previous_id')->nullable();
            $table->text('search_terms')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamp('expires_at')->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'deleted_at', 'created_at'], 'review_documents_queue_idx');
            $table->index(['workspace_id', 'sha256'], 'review_documents_sha_idx');
            $table->index(['status', 'updated_at'], 'review_documents_status_idx');
            $table->index('expires_at', 'review_documents_expires_idx');
            $table->index('previous_id', 'review_documents_previous_idx');
        });

        Schema::create('review_findings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('document_id')->constrained('review_documents')->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('number');
            $table->string('rule_id', 64);
            $table->string('severity', 12);
            $table->string('category', 24);
            $table->string('title_he', 500);
            $table->text('detail_he')->nullable();
            $table->text('fix_he')->nullable();
            $table->string('owner', 12)->default('agent');
            $table->string('person_he', 255)->nullable();
            $table->string('section_he', 255)->nullable();
            // Null for a finding about the whole proposal (a page that could
            // not be read, a check that could not run): listed, never pinned.
            $table->unsignedInteger('page')->nullable();
            $table->jsonb('bbox')->nullable();
            // Every place the same finding applies to ([{page, bbox, label_he}], the
            // first is `page`/`bbox`): one ID failing its check digit on three pages
            // is one finding with three marks.
            $table->jsonb('locations')->nullable();
            $table->jsonb('related')->nullable();
            $table->boolean('verified')->default(false);
            $table->jsonb('verification')->nullable();
            $table->float('confidence')->nullable();
            $table->string('source', 16)->default('reader');
            $table->string('status', 16)->default('open');
            $table->string('dismissed_reason', 500)->nullable();
            $table->foreignId('dismissed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('dismissed_at')->nullable();
            $table->timestamp('seen_at')->nullable();
            $table->timestamps();

            $table->index(['document_id', 'number'], 'review_findings_document_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('review_findings');
        Schema::dropIfExists('review_documents');
    }
};
