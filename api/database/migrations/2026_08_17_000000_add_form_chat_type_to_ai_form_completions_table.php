<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Allow `form_chat` as a completion type.
 *
 * `type` was created as an enum, which each driver implements differently:
 * Postgres backs it with a CHECK constraint, MySQL with a native ENUM, and
 * SQLite ignores it entirely. Doctrine cannot rewrite an enum in place, so the
 * constraint is manipulated per driver rather than through `->change()`.
 * Mirrors the migration that added `formula`.
 */
return new class () extends Migration {
    private const TYPES = ['form', 'fields', 'formula', 'form_chat'];

    private const PREVIOUS_TYPES = ['form', 'fields', 'formula'];

    public function up(): void
    {
        $this->applyTypes(self::TYPES);
    }

    public function down(): void
    {
        // Rows created under the new type would violate the narrowed
        // constraint, so drop them before restoring it.
        DB::table('ai_form_completions')->where('type', 'form_chat')->delete();

        $this->applyTypes(self::PREVIOUS_TYPES);
    }

    private function applyTypes(array $types): void
    {
        $driver = Schema::getConnection()->getDriverName();
        $quoted = collect($types)->map(fn ($type) => "'" . $type . "'")->implode(', ');

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE ai_form_completions DROP CONSTRAINT IF EXISTS ai_form_completions_type_check');
            DB::statement("ALTER TABLE ai_form_completions ADD CONSTRAINT ai_form_completions_type_check CHECK (type::text IN ({$quoted}))");

            return;
        }

        if ($driver === 'mysql' || $driver === 'mariadb') {
            DB::statement("ALTER TABLE ai_form_completions MODIFY COLUMN type ENUM({$quoted}) NOT NULL DEFAULT 'form'");

            return;
        }

        // SQLite (tests) never enforced the enum, so there is nothing to alter.
    }
};
