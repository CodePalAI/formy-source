<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('mcp_form_creation_claims', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->string('operation_type', 128);
            $table->unsignedInteger('operation_version');
            $table->char('identity_scope', 64);
            $table->char('key_hash', 64);
            $table->char('request_hash', 64);
            $table->unsignedBigInteger('workspace_id');
            $table->foreignId('form_id')->nullable()->constrained('forms')->nullOnDelete();
            $table->foreignUuid('source_operation_id')->unique()->constrained('mcp_operations');
            $table->uuid('principal_id');
            $table->uuid('connection_id');
            $table->uuid('consent_id');
            $table->unsignedInteger('consent_version');
            $table->unsignedInteger('policy_version');
            $table->char('proposal_hash', 64);
            $table->char('binding_hash', 64);
            $table->enum('state', ['reserved', 'created', 'pruned']);
            $table->char('result_hash', 64)->nullable();
            $table->longText('payload_ciphertext')->nullable();
            $table->timestampTz('retain_until');
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('payload_pruned_at')->nullable();
            $table->timestampsTz();
            $table->unique(['identity_scope', 'key_hash'], 'mcp_form_creation_identity');
            $table->index(['payload_pruned_at', 'retain_until'], 'mcp_form_creation_retention');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_form_creation_claims');
    }
};
