<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Widen `signing_document_type` from the two-value enum to the allowlist's
 * purpose codes, and add the evidence profile and signer capacity.
 *
 * The enum is implemented per driver: Postgres backs it with a CHECK
 * constraint that `->change()` leaves in place, MySQL with a native ENUM.
 * Purpose codes are versioned with the allowlist and validated by the
 * application, so the column becomes a plain string.
 */
return new class () extends Migration {
    private const LEGACY_TYPES = ['general', 'will'];

    public function up(): void
    {
        $driver = Schema::getConnection()->getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE forms DROP CONSTRAINT IF EXISTS forms_signing_document_type_check');
            DB::statement('ALTER TABLE forms ALTER COLUMN signing_document_type TYPE varchar(64)');
        } elseif ($driver === 'mysql' || $driver === 'mariadb') {
            DB::statement("ALTER TABLE forms MODIFY COLUMN signing_document_type VARCHAR(64) NOT NULL DEFAULT 'general'");
        } else {
            Schema::table('forms', function (Blueprint $table) {
                $table->string('signing_document_type', 64)->default('general')->change();
            });
        }

        Schema::table('forms', function (Blueprint $table) {
            $table->string('signing_evidence_profile', 16)->default('standard');
            $table->string('signing_signer_capacity', 32)->default('self');
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn(['signing_evidence_profile', 'signing_signer_capacity']);
        });

        // Purpose codes outside the old enum would violate the narrowed column.
        DB::table('forms')
            ->whereNotIn('signing_document_type', self::LEGACY_TYPES)
            ->update(['signing_document_type' => 'general']);

        $driver = Schema::getConnection()->getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE forms ALTER COLUMN signing_document_type TYPE varchar(255)');
            DB::statement("ALTER TABLE forms ADD CONSTRAINT forms_signing_document_type_check CHECK (signing_document_type::text IN ('general', 'will'))");

            return;
        }

        if ($driver === 'mysql' || $driver === 'mariadb') {
            DB::statement("ALTER TABLE forms MODIFY COLUMN signing_document_type ENUM('general', 'will') NOT NULL DEFAULT 'general'");

            return;
        }

        Schema::table('forms', function (Blueprint $table) {
            $table->enum('signing_document_type', self::LEGACY_TYPES)->default('general')->change();
        });
    }
};
