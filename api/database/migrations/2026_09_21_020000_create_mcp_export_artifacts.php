<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('mcp_export_sources', function (Blueprint $table) {
            $table->uuid('operation_id')->primary();
            $table->unsignedBigInteger('workspace_id');
            $table->unsignedBigInteger('form_id');
            $table->unsignedBigInteger('definition_revision');
            $table->jsonb('row_ids');
            $table->timestampTz('created_at');
            $table->timestampTz('expires_at');
            $table->timestampTz('next_check_at');
            $table->index(['form_id', 'operation_id'], 'mcp_export_source_form');
            $table->index(['next_check_at', 'operation_id'], 'mcp_export_source_due');
            $table->index(['expires_at', 'operation_id'], 'mcp_export_source_expiry');
        });
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('CREATE INDEX mcp_export_source_rows ON mcp_export_sources USING gin (row_ids)');
        }

        // Origin deletion must not cascade away the only private-object cleanup reference.
        Schema::create('mcp_artifacts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('operation_id')->unique();
            $table->uuid('connection_id');
            $table->uuid('effect_id')->nullable()->unique();
            $table->unsignedBigInteger('workspace_id');
            $table->unsignedBigInteger('form_id');
            $table->string('state', 16);
            $table->string('format', 8);
            $table->unsignedSmallInteger('renderer_version');
            $table->char('binding_hash', 64);
            $table->char('proposal_hash', 64);
            $table->char('snapshot_hash', 64);
            $table->char('content_hash', 64);
            $table->unsignedInteger('planned_bytes');
            $table->unsignedInteger('bytes')->nullable();
            $table->unsignedSmallInteger('row_count');
            $table->timestampTz('expires_at');
            $table->timestampTz('published_at')->nullable();
            $table->timestampTz('invalidated_at')->nullable();
            $table->timestampTz('purged_at')->nullable();
            $table->timestampTz('next_check_at');
            $table->string('failure_code', 32)->nullable();
            $table->timestampsTz();
            $table->index(['connection_id', 'state'], 'mcp_artifact_connection_quota');
            $table->index(['state', 'expires_at'], 'mcp_artifact_expiry');
            $table->index(['next_check_at', 'id'], 'mcp_artifact_cleanup_due');
            $table->index(['form_id', 'state'], 'mcp_artifact_form');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_artifacts');
        Schema::dropIfExists('mcp_export_sources');
    }
};
