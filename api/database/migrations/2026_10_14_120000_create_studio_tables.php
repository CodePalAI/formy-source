<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio: a workspace library of printable forms, the change sets
 * ("runs") applied to them, the templates new forms are generated from, and
 * the list of workspaces allowed to open the studio.
 *
 * Additive only — eight new tables, nothing existing is touched — and
 * invisible to any workspace not listed in `studio_workspace_access`.
 *
 * Two rules shape the schema:
 *
 *  - A file, once stored, is never overwritten. `studio_document_versions` is
 *    insert-only; a run writes new versions next to the old ones, and
 *    `studio_documents.current_version_id` is the only thing a rollback moves.
 *    That pointer carries no foreign key because the two tables reference each
 *    other; the model keeps it inside the document's own versions.
 *  - The health of a document is stored twice: in full as `health` (jsonb),
 *    and as a few denormalised flags the library filters and counts on, so
 *    the KPI strip is one indexed aggregate instead of a JSON scan.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('studio_documents', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->text('folder')->nullable();
            $table->string('title', 500);
            $table->string('original_filename', 500);
            $table->string('format', 8);
            $table->string('language', 8)->nullable();
            $table->string('form_code', 64)->nullable();
            $table->string('version_label', 64)->nullable();
            $table->unsignedInteger('page_count')->nullable();
            $table->string('page_size', 16)->nullable();
            $table->string('producer', 255)->nullable();
            $table->boolean('tagged')->nullable();
            $table->jsonb('health')->nullable();
            $table->unsignedInteger('old_name_count')->default(0);
            $table->boolean('has_old_logo')->default(false);
            $table->boolean('has_fax')->default(false);
            $table->boolean('has_whatsapp')->default(false);
            $table->boolean('outdated_year')->default(false);
            $table->string('inspection_status', 16)->default('pending');
            $table->string('inspection_error', 1000)->nullable();
            $table->uuid('current_version_id')->nullable();
            $table->uuid('paired_document_id')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'deleted_at', 'created_at'], 'studio_documents_library_idx');
            $table->index(['workspace_id', 'form_code'], 'studio_documents_form_code_idx');
            $table->index('current_version_id', 'studio_documents_current_version_idx');
        });

        Schema::create('studio_document_versions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('document_id')->constrained('studio_documents')->cascadeOnDelete();
            $table->unsignedInteger('number');
            $table->uuid('parent_version_id')->nullable();
            $table->uuid('run_id')->nullable();
            $table->string('storage_path', 1024);
            $table->char('sha256', 64);
            $table->unsignedBigInteger('size');
            $table->string('format', 8);
            $table->unsignedInteger('page_count')->nullable();
            $table->string('thumbnail_path', 1024)->nullable();
            $table->text('text_excerpt')->nullable();
            // What the engine's inspection said about this exact file (health,
            // language, form code...). Filled once; the document copies it
            // whenever this version becomes current.
            $table->jsonb('meta')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->nullable();

            $table->unique(['document_id', 'number'], 'studio_document_versions_number_unique');
            $table->index('sha256', 'studio_document_versions_sha256_idx');
            $table->index('run_id', 'studio_document_versions_run_idx');
        });

        Schema::create('studio_runs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->text('instruction');
            $table->jsonb('plan')->nullable();
            $table->string('plan_status', 16)->default('draft');
            $table->string('plan_error', 1000)->nullable();
            $table->char('plan_hash', 64)->nullable();
            $table->char('approved_plan_hash', 64)->nullable();
            $table->jsonb('scope')->nullable();
            $table->jsonb('options')->nullable();
            $table->string('status', 32)->default('draft');
            $table->jsonb('counts')->nullable();
            $table->string('model', 64)->nullable();
            // pending | classifying | ready | failed: the occurrence review
            // fills in after the plan, so the plan itself is never held up.
            $table->string('occurrences_status', 16)->nullable();
            $table->string('preview_status', 16)->nullable();
            // Reproducibility: prompts, raw responses and hashes of every LLM
            // call that shaped the plan. Never regenerated on replay.
            $table->jsonb('llm_trace')->nullable();
            $table->string('batch_id', 64)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('approved_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamp('rolled_back_at')->nullable();
            $table->foreignId('rolled_back_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['workspace_id', 'created_at'], 'studio_runs_workspace_idx');
        });

        Schema::create('studio_run_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('run_id')->constrained('studio_runs')->cascadeOnDelete();
            $table->foreignUuid('document_id')->constrained('studio_documents')->cascadeOnDelete();
            $table->boolean('is_preview')->default(false);
            $table->uuid('base_version_id')->nullable();
            $table->uuid('result_version_id')->nullable();
            $table->string('status', 16)->default('pending');
            $table->string('grade', 8)->nullable();
            // sha256(base_version_sha256 | plan_hash): the same input under
            // the same plan is processed once.
            $table->char('idempotency_key', 64)->nullable();
            $table->jsonb('changes')->nullable();
            $table->jsonb('decisions')->nullable();
            $table->jsonb('qa')->nullable();
            $table->jsonb('preview_paths')->nullable();
            $table->string('output_path', 1024)->nullable();
            $table->string('error', 1000)->nullable();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();

            $table->unique(['run_id', 'document_id', 'is_preview'], 'studio_run_items_document_unique');
            $table->index(['run_id', 'is_preview', 'status'], 'studio_run_items_status_idx');
            $table->index(['run_id', 'finished_at'], 'studio_run_items_finished_idx');
        });

        // Every place in the selection where a rename needs judgment: the
        // ambiguous short references, the full name inside legal text, and
        // the protected phrases (shown, never changed). Classified before the
        // run so a person can review the model's suggestions and decide; the
        // run then applies those decisions instead of asking again.
        Schema::create('studio_run_occurrences', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('run_id')->constrained('studio_runs')->cascadeOnDelete();
            $table->foreignUuid('document_id')->constrained('studio_documents')->cascadeOnDelete();
            $table->string('rule_id', 16);
            $table->string('kind', 16);
            $table->string('pattern', 200);
            $table->string('variant', 200);
            // nth time this surface form occurs in the document's text, which
            // is how an engine match is paired with this row at apply time.
            $table->unsignedInteger('ordinal')->default(1);
            $table->unsignedInteger('page')->nullable();
            $table->string('before', 600)->nullable();
            $table->string('match', 300);
            $table->string('after', 600)->nullable();
            $table->string('context_class', 24)->nullable();
            $table->jsonb('suggestion')->nullable();
            $table->string('decision', 8)->nullable();
            $table->boolean('protected')->default(false);
            // The suggestion keeps the text and waits for a person (legal text
            // under "review", or a reference the model was unsure about).
            $table->boolean('needs_review')->default(false);
            $table->timestamp('created_at')->nullable();

            $table->index(['run_id', 'context_class'], 'studio_run_occurrences_class_idx');
            $table->index(['run_id', 'document_id'], 'studio_run_occurrences_document_idx');
        });

        Schema::create('studio_templates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('name', 255);
            $table->string('base_docx_path', 1024)->nullable();
            $table->jsonb('settings')->nullable();
            $table->boolean('is_default')->default(false);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index('workspace_id', 'studio_templates_workspace_idx');
        });

        Schema::create('studio_generated_forms', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('template_id')->nullable()->constrained('studio_templates')->nullOnDelete();
            $table->string('status', 16)->default('pending');
            $table->jsonb('chat')->nullable();
            $table->jsonb('spec')->nullable();
            $table->jsonb('files')->nullable();
            $table->jsonb('llm_trace')->nullable();
            $table->string('error', 1000)->nullable();
            $table->uuid('document_id')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index('workspace_id', 'studio_generated_forms_workspace_idx');
        });

        // Which workspaces may open the studio. A temporary gate, deliberately
        // outside `config/plans.php` and `config/feature-flags.php`: both feed
        // the native-entitlement fingerprint, and changing them mid-sprint
        // would hold every deploy for a reseal. After the demo this moves to
        // the `document_studio` plan feature in one planned reseal.
        Schema::create('studio_workspace_access', function (Blueprint $table) {
            $table->foreignId('workspace_id')->primary()->constrained()->cascadeOnDelete();
            $table->foreignId('enabled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('enabled_at')->nullable();
            $table->string('note', 255)->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('studio_workspace_access');
        Schema::dropIfExists('studio_generated_forms');
        Schema::dropIfExists('studio_templates');
        Schema::dropIfExists('studio_run_occurrences');
        Schema::dropIfExists('studio_run_items');
        Schema::dropIfExists('studio_runs');
        Schema::dropIfExists('studio_document_versions');
        Schema::dropIfExists('studio_documents');
    }
};
