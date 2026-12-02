<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    private const CHECKS = [
        'oauth_authentication_namespaces' => [
            'oauth_namespace_provider_check' => ["{provider} IN ('google', 'facebook')", ['provider']],
            'oauth_namespace_revision_check' => ['{revision} BETWEEN 1 AND 2147483647', ['revision']],
        ],
        'oauth_providers' => [
            'oauth_provider_authentication_complete' => [
                '({authentication_binding_id} IS NULL AND {authentication_namespace_revision} IS NULL'
                    .' AND {authentication_namespace_key} IS NULL AND {authentication_enrolled_at} IS NULL)'
                    ." OR ({provider} IN ('google', 'facebook') AND {identity_key} IS NOT NULL"
                    .' AND {authentication_binding_id} IS NOT NULL AND {authentication_namespace_revision} IS NOT NULL'
                    .' AND {authentication_namespace_revision} BETWEEN 1 AND 2147483647'
                    .' AND {authentication_namespace_key} IS NOT NULL AND {authentication_enrolled_at} IS NOT NULL)',
                ['provider', 'identity_key', 'authentication_binding_id', 'authentication_namespace_revision',
                    'authentication_namespace_key', 'authentication_enrolled_at'],
            ],
        ],
        'oauth_login_provenance_attempts' => [
            'oauth_login_method_check' => ["{method} IN ('google', 'google_one_tap', 'facebook')", ['method']],
            'oauth_login_namespace_revision_check' => ['{namespace_revision} BETWEEN 1 AND 2147483647', ['namespace_revision']],
            'oauth_login_security_revision_check' => ['{actor_security_revision} BETWEEN 1 AND 2147483647', ['actor_security_revision']],
            'oauth_login_expiry_check' => ['{expires_at} > {created_at}', ['expires_at', 'created_at']],
            'oauth_login_pending_check' => ['{mfa_required} OR {pending_token_hash} IS NULL', ['mfa_required', 'pending_token_hash']],
            'oauth_login_namespace_method_check' => [
                "({method} IN ('google', 'google_one_tap') AND {namespace_provider} = 'google')"
                    ." OR ({method} = 'facebook' AND {namespace_provider} = 'facebook')",
                ['method', 'namespace_provider'],
            ],
        ],
    ];

    public function up(): void
    {
        $driver = DB::connection()->getDriverName();
        if (! in_array($driver, ['pgsql', 'sqlite', 'mysql', 'mariadb'], true)) {
            throw new LogicException('Unsupported native OAuth provenance database driver.');
        }

        Schema::create('oauth_identity_mutexes', function (Blueprint $table): void {
            $table->char('identity_key', 64)->primary();
        });
        Schema::create('oauth_authentication_namespaces', function (Blueprint $table): void {
            $table->string('provider', 32)->primary();
            $table->string('authority');
            $table->string('client_id');
            $table->char('config_key', 64);
            $table->unsignedInteger('revision');
            $table->boolean('enabled')->default(false);
        });
        Schema::table('oauth_providers', function (Blueprint $table): void {
            $table->char('identity_key', 64)->nullable()->unique('oauth_provider_identity_key_unique');
            $table->uuid('authentication_binding_id')->nullable()->unique('oauth_provider_auth_binding_unique');
            $table->unsignedInteger('authentication_namespace_revision')->nullable();
            $table->char('authentication_namespace_key', 64)->nullable();
            $table->timestamp('authentication_enrolled_at', 6)->nullable();
        });

        $columns = match ($driver) {
            'pgsql' => 'provider COLLATE "C", provider_user_id COLLATE "C"',
            'sqlite' => 'provider COLLATE BINARY, provider_user_id COLLATE BINARY',
            default => 'provider, provider_user_id',
        };
        DB::statement("CREATE INDEX oauth_provider_tuple_lookup ON oauth_providers ({$columns})");

        Schema::create('oauth_login_provenance_attempts', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('oauth_provider_id')->constrained('oauth_providers')->cascadeOnDelete();
            $table->string('method', 32);
            $table->char('identity_key', 64);
            $table->string('namespace_provider', 32);
            $table->foreign('namespace_provider')->references('provider')
                ->on('oauth_authentication_namespaces')->restrictOnDelete();
            $table->unsignedInteger('namespace_revision');
            $table->char('namespace_key', 64);
            $table->unsignedInteger('actor_security_revision');
            $table->boolean('mfa_required');
            $table->char('pending_token_hash', 64)->nullable()->unique('oauth_login_pending_token_unique');
            $table->timestamp('created_at', 6);
            $table->timestamp('expires_at', 6);
            $table->timestamp('consumed_at', 6)->nullable();
            $table->index('user_id', 'oauth_login_attempt_user');
            $table->index('oauth_provider_id', 'oauth_login_attempt_provider');
            $table->index(['expires_at', 'id'], 'oauth_login_attempt_expiry');
        });

        foreach (self::CHECKS as $table => $checks) {
            foreach ($checks as $name => [$expression, $columns]) {
                $this->addCheck($driver, $table, $name, $expression, $columns);
            }
        }
    }

    public function down(): void
    {
        $driver = DB::connection()->getDriverName();
        if ($driver === 'sqlite') {
            foreach (self::CHECKS as $checks) {
                foreach (array_keys($checks) as $name) {
                    DB::statement("DROP TRIGGER IF EXISTS {$name}_insert");
                    DB::statement("DROP TRIGGER IF EXISTS {$name}_update");
                }
            }
        } else {
            $drop = $driver === 'mysql' ? 'DROP CHECK' : 'DROP CONSTRAINT';
            DB::statement("ALTER TABLE oauth_providers {$drop} oauth_provider_authentication_complete");
        }
        Schema::dropIfExists('oauth_login_provenance_attempts');
        Schema::table('oauth_providers', function (Blueprint $table): void {
            $table->dropIndex('oauth_provider_tuple_lookup');
            $table->dropUnique('oauth_provider_identity_key_unique');
            $table->dropUnique('oauth_provider_auth_binding_unique');
            $table->dropColumn([
                'identity_key', 'authentication_binding_id', 'authentication_namespace_revision',
                'authentication_namespace_key', 'authentication_enrolled_at',
            ]);
        });
        Schema::dropIfExists('oauth_authentication_namespaces');
        Schema::dropIfExists('oauth_identity_mutexes');
    }

    private function addCheck(string $driver, string $table, string $name, string $expression, array $columns): void
    {
        $grammar = DB::connection()->getQueryGrammar();
        $replacements = [];
        foreach ($columns as $column) {
            $replacements['{'.$column.'}'] = ($driver === 'sqlite' ? 'NEW.' : '').$grammar->wrap($column);
        }
        $expression = strtr($expression, $replacements);
        if ($driver !== 'sqlite') {
            DB::statement("ALTER TABLE {$table} ADD CONSTRAINT {$name} CHECK ({$expression})");

            return;
        }

        // SQLite cannot add a table CHECK to the existing native provider table.
        foreach (['insert', 'update'] as $event) {
            DB::statement("CREATE TRIGGER {$name}_{$event} BEFORE {$event} ON {$table}"
                ." WHEN NOT ({$expression}) BEGIN SELECT RAISE(ABORT, '{$name}'); END");
        }
    }
};
