<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Admit Sign in with Apple to native OAuth authentication provenance.
 *
 * 2026_09_23_090000 wrote the native providers into four checks (constraints,
 * or triggers on SQLite) as Google, Google One Tap and Facebook. This widens
 * the same four to Apple under the same names, so that migration's down() still
 * finds them. No row is read or written, and Apple provenance stays unavailable
 * until an operator creates its namespace with `native-oauth:namespace apple`.
 */
return new class () extends Migration {
    private const BEFORE = [
        'oauth_authentication_namespaces' => [
            'oauth_namespace_provider_check' => ["{provider} IN ('google', 'facebook')", ['provider']],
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
            'oauth_login_namespace_method_check' => [
                "({method} IN ('google', 'google_one_tap') AND {namespace_provider} = 'google')"
                    ." OR ({method} = 'facebook' AND {namespace_provider} = 'facebook')",
                ['method', 'namespace_provider'],
            ],
        ],
    ];

    private const AFTER = [
        'oauth_authentication_namespaces' => [
            'oauth_namespace_provider_check' => ["{provider} IN ('google', 'facebook', 'apple')", ['provider']],
        ],
        'oauth_providers' => [
            'oauth_provider_authentication_complete' => [
                '({authentication_binding_id} IS NULL AND {authentication_namespace_revision} IS NULL'
                    .' AND {authentication_namespace_key} IS NULL AND {authentication_enrolled_at} IS NULL)'
                    ." OR ({provider} IN ('google', 'facebook', 'apple') AND {identity_key} IS NOT NULL"
                    .' AND {authentication_binding_id} IS NOT NULL AND {authentication_namespace_revision} IS NOT NULL'
                    .' AND {authentication_namespace_revision} BETWEEN 1 AND 2147483647'
                    .' AND {authentication_namespace_key} IS NOT NULL AND {authentication_enrolled_at} IS NOT NULL)',
                ['provider', 'identity_key', 'authentication_binding_id', 'authentication_namespace_revision',
                    'authentication_namespace_key', 'authentication_enrolled_at'],
            ],
        ],
        'oauth_login_provenance_attempts' => [
            'oauth_login_method_check' => ["{method} IN ('google', 'google_one_tap', 'facebook', 'apple')", ['method']],
            'oauth_login_namespace_method_check' => [
                "({method} IN ('google', 'google_one_tap') AND {namespace_provider} = 'google')"
                    ." OR ({method} = 'facebook' AND {namespace_provider} = 'facebook')"
                    ." OR ({method} = 'apple' AND {namespace_provider} = 'apple')",
                ['method', 'namespace_provider'],
            ],
        ],
    ];

    public function up(): void
    {
        $this->replace(self::AFTER);
    }

    /**
     * Fails, by design, while any Apple namespace, enrollment or login
     * candidate exists: the narrower checks cannot hold over those rows.
     */
    public function down(): void
    {
        $this->replace(self::BEFORE);
    }

    private function replace(array $checks): void
    {
        $driver = DB::connection()->getDriverName();
        if (! in_array($driver, ['pgsql', 'sqlite', 'mysql', 'mariadb'], true)) {
            throw new LogicException('Unsupported native OAuth provenance database driver.');
        }

        foreach ($checks as $table => $constraints) {
            foreach ($constraints as $name => [$expression, $columns]) {
                $this->dropCheck($driver, $table, $name);
                $this->addCheck($driver, $table, $name, $expression, $columns);
            }
        }
    }

    private function dropCheck(string $driver, string $table, string $name): void
    {
        if ($driver === 'sqlite') {
            DB::statement("DROP TRIGGER IF EXISTS {$name}_insert");
            DB::statement("DROP TRIGGER IF EXISTS {$name}_update");

            return;
        }

        $drop = $driver === 'mysql' ? 'DROP CHECK' : 'DROP CONSTRAINT';
        DB::statement("ALTER TABLE {$table} {$drop} {$name}");
    }

    /**
     * The same rendering as 2026_09_23_090000's, so the checks it leaves behind
     * are the ones that migration would have written had Apple been listed.
     */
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

        foreach (['insert', 'update'] as $event) {
            DB::statement("CREATE TRIGGER {$name}_{$event} BEFORE {$event} ON {$table}"
                ." WHEN NOT ({$expression}) BEGIN SELECT RAISE(ABORT, '{$name}'); END");
        }
    }
};
