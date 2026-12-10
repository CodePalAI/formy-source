<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('mcp_oauth_clients', function (Blueprint $table) {
            $table->text('protocol_client_id')->nullable();
        });
        Schema::create('mcp_client_identities', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->text('issuer');
            $table->text('protocol_client_id');
            $table->foreignUuid('current_client_id')->nullable()->constrained('mcp_oauth_clients')->nullOnDelete();
            $table->unsignedInteger('version')->default(0);
            $table->string('state', 32);
            $table->timestamp('fresh_until')->nullable();
            $table->timestamps();
        });
        Schema::create('mcp_client_metadata_versions', function (Blueprint $table) {
            $table->foreignUuid('client_id')->primary()->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->string('identity_id', 64);
            $table->foreign('identity_id')->references('id')->on('mcp_client_identities')->restrictOnDelete();
            $table->unsignedInteger('version');
            $table->text('issuer');
            $table->text('protocol_client_id');
            $table->string('registration_mode', 24);
            $table->string('profile_id', 80);
            $table->string('profile_fingerprint', 64);
            $table->string('metadata_fingerprint', 64);
            $table->text('snapshot');
            $table->timestamp('created_at');
            $table->unique(['identity_id', 'version']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_client_metadata_versions');
        Schema::dropIfExists('mcp_client_identities');
        Schema::table('mcp_oauth_clients', function (Blueprint $table) {
            $table->dropColumn('protocol_client_id');
        });
    }
};
