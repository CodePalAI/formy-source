<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('mcp_oauth_limits', function (Blueprint $table) {
            $table->string('id')->primary();
        });
        DB::table('mcp_oauth_limits')->insert([['id' => 'clients'], ['id' => 'authorization_requests']]);

        Schema::create('mcp_oauth_clients', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 160);
            $table->string('secret')->nullable();
            $table->timestamp('secret_expires_at')->nullable();
            $table->string('provider');
            $table->text('redirect_uris');
            $table->text('grant_types');
            $table->text('scopes');
            $table->string('token_endpoint_auth_method', 32);
            $table->string('application_type', 16);
            $table->string('registration_profile', 80)->index();
            $table->boolean('revoked')->default(false);
            $table->timestamps();
        });

        Schema::create('mcp_connections', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->unsignedInteger('consent_version')->default(0);
            $table->timestamp('revoked_at')->nullable();
            $table->string('revocation_reason', 40)->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'revoked_at']);
        });

        Schema::create('mcp_consents', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('connection_id')->constrained('mcp_connections')->cascadeOnDelete();
            $table->unsignedInteger('version');
            $table->unsignedInteger('policy_version');
            $table->text('authority');
            $table->string('authority_hash', 64);
            $table->string('actor_security_stamp', 64);
            $table->timestamp('created_at');
            $table->timestamp('expires_at')->index();
            $table->unique(['connection_id', 'version']);
        });

        Schema::create('mcp_oauth_principals', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('connection_id')->constrained('mcp_connections')->cascadeOnDelete();
            $table->foreignUuid('consent_id')->unique()->constrained('mcp_consents')->cascadeOnDelete();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->text('resource_url');
            $table->text('issuer');
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
        });

        Schema::create('mcp_authorization_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->text('parameters');
            $table->string('handoff_hash', 64);
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('browser_token_hash', 64)->nullable();
            $table->string('decision_hash', 64)->nullable();
            $table->timestamp('consumed_at')->nullable();
            $table->timestamp('expires_at')->index();
            $table->timestamps();
        });

        Schema::create('mcp_refresh_families', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('principal_id')->constrained('mcp_oauth_principals')->cascadeOnDelete();
            $table->timestamp('expires_at')->index();
            $table->timestamp('last_used_at');
            $table->timestamp('revoked_at')->nullable();
            $table->string('revocation_reason', 40)->nullable();
            $table->timestamps();
        });

        Schema::create('mcp_oauth_auth_codes', function (Blueprint $table) {
            $table->string('id', 80)->primary();
            $table->foreignUuid('user_id')->constrained('mcp_oauth_principals')->cascadeOnDelete();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->text('scopes');
            $table->boolean('revoked')->default(false);
            $table->timestamp('expires_at')->index();
        });

        Schema::create('mcp_oauth_access_tokens', function (Blueprint $table) {
            $table->string('id', 80)->primary();
            $table->foreignUuid('user_id')->constrained('mcp_oauth_principals')->cascadeOnDelete();
            $table->foreignUuid('client_id')->constrained('mcp_oauth_clients')->cascadeOnDelete();
            $table->foreignUuid('family_id')->constrained('mcp_refresh_families')->cascadeOnDelete();
            $table->text('scopes');
            $table->boolean('revoked')->default(false);
            $table->timestamp('expires_at')->index();
            $table->timestamps();
        });

        Schema::create('mcp_oauth_refresh_tokens', function (Blueprint $table) {
            $table->string('id', 80)->primary();
            $table->string('access_token_id', 80)->unique();
            $table->foreign('access_token_id')->references('id')->on('mcp_oauth_access_tokens')->cascadeOnDelete();
            $table->foreignUuid('family_id')->constrained('mcp_refresh_families')->cascadeOnDelete();
            $table->boolean('revoked')->default(false);
            $table->timestamp('consumed_at')->nullable();
            $table->timestamp('expires_at')->index();
        });
    }

    public function down(): void
    {
        foreach ([
            'mcp_oauth_refresh_tokens', 'mcp_oauth_access_tokens', 'mcp_oauth_auth_codes',
            'mcp_refresh_families', 'mcp_authorization_requests', 'mcp_oauth_principals',
            'mcp_consents', 'mcp_connections', 'mcp_oauth_clients', 'mcp_oauth_limits',
        ] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
