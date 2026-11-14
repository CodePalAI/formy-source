<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('mcp_oauth_access_tokens', function (Blueprint $table) {
            $table->timestampTz('explicit_revoked_at')->nullable();
        });
        Schema::table('mcp_refresh_families', function (Blueprint $table) {
            $table->unsignedInteger('authority_revision')->default(0);
        });
        Schema::table('mcp_operations', function (Blueprint $table) {
            $table->unsignedSmallInteger('execution_authority_version')->default(0);
            $table->unsignedInteger('execution_family_revision')->nullable();
            $table->char('execution_targets_hash', 64)->nullable();
        });
        Schema::create('mcp_execution_grants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('operation_id')->unique()->constrained('mcp_operations')->cascadeOnDelete();
            $table->foreignUuid('approval_id')->nullable()->constrained('mcp_approvals')->cascadeOnDelete();
            $table->unsignedSmallInteger('authority_version');
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('principal_id')->constrained('mcp_oauth_principals')->cascadeOnDelete();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->foreignUuid('connection_id')->constrained('mcp_connections')->cascadeOnDelete();
            $table->foreignUuid('consent_id')->constrained('mcp_consents')->cascadeOnDelete();
            $table->unsignedInteger('consent_version');
            $table->unsignedInteger('policy_version');
            $table->foreignUuid('family_id')->constrained('mcp_refresh_families')->cascadeOnDelete();
            $table->unsignedInteger('family_revision');
            $table->string('source_token_id', 100)->index();
            $table->string('issuer', 2048);
            $table->string('resource_url', 2048);
            $table->json('scope_ceiling');
            $table->string('operation_type', 128);
            $table->unsignedInteger('operation_version');
            $table->unsignedInteger('schema_version');
            $table->char('request_hash', 64);
            $table->char('proposal_hash', 64);
            $table->char('binding_hash', 64);
            $table->char('authority_fingerprint', 64);
            $table->char('targets_hash', 64);
            $table->longText('payload_ciphertext')->nullable();
            $table->timestampTz('consent_expires_at');
            $table->timestampTz('family_expires_at');
            $table->timestampTz('family_idle_expires_at');
            $table->timestampTz('expires_at');
            $table->timestampTz('revoked_at')->nullable();
            $table->string('revocation_reason', 40)->nullable();
            $table->timestampsTz();
            $table->index(['revoked_at', 'expires_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_execution_grants');
        Schema::table('mcp_operations', function (Blueprint $table) {
            $table->dropColumn(['execution_authority_version', 'execution_family_revision', 'execution_targets_hash']);
        });
        Schema::table('mcp_refresh_families', fn (Blueprint $table) => $table->dropColumn('authority_revision'));
        Schema::table('mcp_oauth_access_tokens', fn (Blueprint $table) => $table->dropColumn('explicit_revoked_at'));
    }
};
