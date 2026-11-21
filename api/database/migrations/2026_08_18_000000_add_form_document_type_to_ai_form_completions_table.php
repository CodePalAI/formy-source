<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Allow `form_document` as a completion type.
 *
 * Backs "upload a paper form, get a digital one": the vision pass that reads an
 * uploaded scan into a form description runs through the same completion table
 * as every other AI job, so it needs the same enum widening treatment.
 *
 * `type` was created as an enum, which each driver implements differently:
 * Postgres backs it with a CHECK constraint, MySQL with a native ENUM, and
 * SQLite ignores it entirely. Doctrine cannot rewrite an enum in place, so the
 * constraint is manipulated per driver rather than through `->change()`.
 * Mirrors the migration that added `form_chat`.
 */
return new class () extends Migration {
    private const TYPES = ['form', 'fields', 'formula', 'form_chat', 'form_document'];

    private const PREVIOUS_TYPES = ['form', 'fields', 'formula', 'form_chat'];

    public function up(): void
    {
        $this->applyTypes(self::TYPES);
    }

    public function down(): void
    {
        // Rows created under the new type would violate the narrowed
        // constraint, so drop them before restoring it.
        DB::table('ai_form_completions')->where('type', 'form_document')->delete();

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
