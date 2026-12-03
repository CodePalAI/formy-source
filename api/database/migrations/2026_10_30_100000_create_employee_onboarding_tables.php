<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Employee onboarding (קליטת עובדים): a workspace's document catalog and
 * contract types, one employee file ("case") per hire with an item per
 * required document, the files and pages filed into those items, the hire's
 * personal links, product roles, and the case activity log.
 *
 * Additive only — ten new tables, nothing existing is touched — and
 * unreachable unless the workspace has the `employee_onboarding` plan
 * feature (granted per account by the flag of the same name).
 *
 * Sensitive content (ID photos, bank letters, police certificates) never sits
 * in these rows: files live on the private disk under
 * `employees/{workspace}/…`; rows hold paths, states and the few extracted
 * values HR needs to check a document against the case.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('employee_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('org_name', 200)->nullable();
            $table->string('logo_path', 1024)->nullable();
            // Up to two organisation-chosen fields shown on every summary.
            $table->jsonb('summary_fields')->nullable();
            // Invitation, reminder and fix-request texts.
            $table->jsonb('message_templates')->nullable();
            $table->unsignedSmallInteger('link_ttl_days')->default(30);
            $table->unsignedSmallInteger('stall_days')->default(5);
            $table->timestamp('catalog_seeded_at')->nullable();
            $table->timestamp('setup_completed_at')->nullable();
            $table->timestamp('sample_loaded_at')->nullable();
            $table->timestamps();
        });

        Schema::create('employee_member_roles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('role', 16);
            $table->timestamps();

            $table->unique(['workspace_id', 'user_id']);
        });

        Schema::create('employee_document_types', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            // Fixed, unique index number (מספר מפתוח). An archived type keeps
            // its number so it is never reused for something else.
            $table->unsignedInteger('index_number');
            // Stable key of a preloaded type (form_101, id_card, …); null for
            // types the organisation adds.
            $table->string('key', 40)->nullable();
            $table->string('name', 200);
            $table->string('kind', 16); // fill | upload | pension | contract
            $table->string('signature_mode', 16)->default('none'); // none | confirm | draw
            $table->boolean('requires_review')->default(true);
            $table->string('required_for', 16)->default('all'); // all | contract_types
            $table->jsonb('required_contract_type_ids')->nullable();
            $table->jsonb('due_rule')->nullable();
            $table->text('instructions')->nullable();
            $table->text('example')->nullable();
            $table->text('consent_text')->nullable();
            // Named upload parts (front, appendix…) for upload kinds.
            $table->jsonb('parts')->nullable();
            // Formy field schema of a digital sub-form (fill kind).
            $table->jsonb('fields')->nullable();
            // Where the fields came from: the org's own file, when imported.
            $table->string('source_file_name', 500)->nullable();
            $table->string('import_status', 16)->nullable(); // pending | ready | failed
            $table->unsignedInteger('position')->default(0);
            $table->boolean('is_sample')->default(false);
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();

            $table->unique(['workspace_id', 'index_number']);
            $table->index(['workspace_id', 'archived_at', 'position']);
        });

        Schema::create('employee_contract_types', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('name', 200);
            $table->string('role', 200)->nullable();
            $table->decimal('hourly_rate', 10, 2)->nullable();
            $table->string('file_path', 1024)->nullable();
            $table->string('file_name', 500)->nullable();
            $table->string('file_mime', 120)->nullable();
            $table->unsignedBigInteger('file_size')->nullable();
            // The file as PDF (the original when it already is one).
            $table->string('pdf_path', 1024)->nullable();
            $table->unsignedInteger('page_count')->nullable();
            $table->text('text_excerpt')->nullable();
            // Fill-in spots: [{key,label,page,x,y,w,h}] in page fractions.
            $table->jsonb('fields')->nullable();
            // One or two extra values HR records per hire for the summary.
            $table->jsonb('summary_fields')->nullable();
            $table->jsonb('extra_document_type_ids')->nullable();
            // What Formy read from the file: {name, role, hourly_rate, confidence, source}.
            $table->jsonb('proposed')->nullable();
            $table->string('status', 16)->default('ready'); // processing | needs_review | ready | failed
            $table->unsignedInteger('position')->default(0);
            $table->boolean('is_sample')->default(false);
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'archived_at', 'position']);
        });

        Schema::create('employee_cases', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('owner_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('contract_type_id')->nullable()->constrained('employee_contract_types')->nullOnDelete();
            $table->string('full_name', 200);
            $table->string('id_number', 9)->nullable();
            $table->string('phone', 32)->nullable();
            $table->string('email', 320)->nullable();
            $table->string('role', 200)->nullable();
            $table->decimal('hourly_rate', 10, 2)->nullable();
            $table->date('start_date')->nullable();
            $table->string('site', 200)->nullable();
            // Values of the contract type's and the organisation's summary fields.
            $table->jsonb('extra')->nullable();
            // draft | sent | in_progress | waiting | review | returned | completed
            $table->string('status', 16)->default('draft');
            $table->timestamp('status_changed_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('first_opened_at')->nullable();
            $table->timestamp('last_hire_activity_at')->nullable();
            $table->timestamp('last_reminded_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->text('notes')->nullable();
            $table->string('batch', 64)->nullable();
            $table->boolean('is_sample')->default(false);
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'archived_at', 'status']);
            $table->index(['workspace_id', 'id_number']);
            $table->index(['workspace_id', 'contract_type_id']);
        });

        Schema::create('employee_case_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('case_id')->constrained('employee_cases')->cascadeOnDelete();
            $table->foreignId('document_type_id')->constrained('employee_document_types')->cascadeOnDelete();
            $table->string('state', 16)->default('missing'); // missing | submitted | review | approved | rejected
            $table->boolean('required')->default(true);
            $table->date('due_date')->nullable();
            // Sub-form answers, pension choice, a draft the hire is still filling.
            $table->jsonb('data')->nullable();
            $table->jsonb('draft')->nullable();
            $table->string('signature_path', 1024)->nullable();
            $table->timestamp('signed_at')->nullable();
            $table->timestamp('confirmed_at')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->timestamp('reviewed_at')->nullable();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('rejection_reason')->nullable();
            $table->unsignedSmallInteger('rejection_count')->default(0);
            $table->timestamps();

            $table->unique(['case_id', 'document_type_id']);
            $table->index(['state', 'submitted_at']);
        });

        Schema::create('employee_files', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('case_id')->constrained('employee_cases')->cascadeOnDelete();
            // The item the file was uploaded for; null for "everything in one file".
            $table->foreignId('item_id')->nullable()->constrained('employee_case_items')->nullOnDelete();
            $table->string('part_key', 40)->nullable();
            $table->string('source', 8); // hire | hr | sample
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('original_name', 500);
            $table->string('mime', 120);
            $table->unsignedBigInteger('size');
            $table->char('sha256', 64);
            $table->string('path', 1024);
            $table->string('pdf_path', 1024)->nullable();
            $table->unsignedInteger('page_count')->default(0);
            $table->string('status', 16)->default('processing'); // processing | filed | failed
            $table->timestamp('filed_at')->nullable();
            $table->timestamps();

            $table->index(['case_id', 'created_at']);
        });

        Schema::create('employee_file_pages', function (Blueprint $table) {
            $table->id();
            $table->foreignUuid('file_id')->constrained('employee_files')->cascadeOnDelete();
            $table->foreignId('case_id')->constrained('employee_cases')->cascadeOnDelete();
            $table->unsignedInteger('page_number');
            $table->string('image_path', 1024)->nullable();
            $table->string('thumb_path', 1024)->nullable();
            $table->unsignedInteger('width')->nullable();
            $table->unsignedInteger('height')->nullable();
            // The page's text layer, when the file had one. Used to classify.
            $table->text('text')->nullable();
            // The item this page is filed under; null while unfiled.
            $table->foreignId('item_id')->nullable()->constrained('employee_case_items')->nullOnDelete();
            $table->string('part_key', 40)->nullable();
            // {document_type_id, key, confidence, source: ai|text|declared|manual, reason}
            $table->jsonb('classification')->nullable();
            // {full_name, id_number, bank, branch, account, fund_name, issue_date}
            $table->jsonb('extracted')->nullable();
            // [{code, message}] e.g. id_mismatch
            $table->jsonb('warnings')->nullable();
            $table->boolean('ignored')->default(false);
            $table->timestamp('confirmed_at')->nullable();
            $table->foreignId('confirmed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['file_id', 'page_number']);
            $table->index(['case_id', 'item_id']);
        });

        Schema::create('employee_portal_links', function (Blueprint $table) {
            $table->id();
            $table->foreignId('case_id')->constrained('employee_cases')->cascadeOnDelete();
            // sha256 of the token; the token itself is never stored.
            $table->char('token_hash', 64)->unique();
            $table->string('scope', 8)->default('case'); // case | item
            $table->foreignId('item_id')->nullable()->constrained('employee_case_items')->cascadeOnDelete();
            $table->string('channel', 16)->nullable(); // copy | sms | email | whatsapp
            $table->timestamp('expires_at');
            $table->timestamp('revoked_at')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->unsignedInteger('use_count')->default(0);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['case_id', 'revoked_at']);
        });

        Schema::create('employee_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('case_id')->nullable()->constrained('employee_cases')->cascadeOnDelete();
            $table->string('actor_type', 8); // user | hire | system
            $table->foreignId('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 64);
            $table->string('subject_type', 32)->nullable();
            $table->string('subject_id', 64)->nullable();
            // Names, states, counts, channels. Never document content or extracted values.
            $table->jsonb('meta')->nullable();
            $table->char('ip_hash', 64)->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['workspace_id', 'created_at']);
            $table->index(['case_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_events');
        Schema::dropIfExists('employee_portal_links');
        Schema::dropIfExists('employee_file_pages');
        Schema::dropIfExists('employee_files');
        Schema::dropIfExists('employee_case_items');
        Schema::dropIfExists('employee_cases');
        Schema::dropIfExists('employee_contract_types');
        Schema::dropIfExists('employee_document_types');
        Schema::dropIfExists('employee_member_roles');
        Schema::dropIfExists('employee_settings');
    }
};
