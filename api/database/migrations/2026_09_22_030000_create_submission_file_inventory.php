<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('submission_file_capacity', function (Blueprint $table): void {
            $table->unsignedInteger('id')->primary();
            $table->string('backend_binding', 64)->nullable();
            $table->unsignedBigInteger('pending_objects')->default(0);
            $table->unsignedBigInteger('pending_bytes')->default(0);
        });
        DB::table('submission_file_capacity')->insert(['id' => 1]);

        // Deliberately no parent FKs: erasure and its charges outlive parent deletion.
        Schema::create('submission_file_budgets', function (Blueprint $table): void {
            $table->unsignedBigInteger('workspace_id')->primary();
            $table->unsignedBigInteger('pending_objects')->default(0);
            $table->unsignedBigInteger('pending_bytes')->default(0);
            $table->unsignedBigInteger('committed_bytes')->default(0);
        });
        Schema::create('submission_file_objects', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('generation')->unique();
            $table->string('backend_binding', 64);
            $table->unsignedBigInteger('workspace_id')->index();
            $table->unsignedBigInteger('form_id');
            $table->string('field_id', 255);
            $table->string('principal_kind', 24);
            $table->unsignedBigInteger('actor_id')->nullable();
            $table->unsignedBigInteger('form_revision');
            $table->unsignedBigInteger('submission_id')->nullable();
            $table->unsignedBigInteger('submission_revision')->nullable();
            $table->string('intent_binding', 64);
            $table->string('source_kind', 24);
            $table->string('disk', 64);
            $table->string('path', 255)->unique();
            $table->string('reference', 255);
            $table->string('name', 255)->nullable();
            $table->string('mime_type', 127)->nullable();
            $table->unsignedBigInteger('reserved_bytes');
            $table->unsignedBigInteger('bytes')->nullable();
            $table->string('digest', 64)->nullable();
            $table->string('state', 24);
            $table->string('charge', 16)->default('pending');
            $table->unsignedBigInteger('adopted_submission_id')->nullable()->index();
            $table->timestampTz('expires_at');
            $table->unsignedInteger('cleanup_seconds');
            $table->timestampTz('erased_at')->nullable();
            $table->timestampsTz();
            $table->index(['state', 'expires_at']);
        });
        Schema::table('form_submission_file_deletions', function (Blueprint $table): void {
            $table->uuid('inventory_id')->nullable();
            $table->uuid('inventory_generation')->nullable();
            $table->timestampTz('inventory_cleanup_due_at')->nullable()->index();
            $table->unique(['inventory_id', 'inventory_generation'], 'submission_file_inventory_erasure_unique');
        });
    }

    public function down(): void
    {
        Schema::table('form_submission_file_deletions', function (Blueprint $table): void {
            $table->dropUnique('submission_file_inventory_erasure_unique');
            $table->dropColumn(['inventory_id', 'inventory_generation', 'inventory_cleanup_due_at']);
        });
        Schema::dropIfExists('submission_file_objects');
        Schema::dropIfExists('submission_file_budgets');
        Schema::dropIfExists('submission_file_capacity');
    }
};
