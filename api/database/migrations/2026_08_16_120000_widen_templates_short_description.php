<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Widen `templates.short_description` so it can hold what the app already accepts.
 *
 * ## The mismatch
 *
 * `FormTemplateRequest` validates this field as `max:1000`, but the column was
 * created as `string()` — `varchar(255)`. The schema was therefore stricter
 * than the contract the application advertises, so a template with a
 * short description between 256 and 1,000 characters passes validation and then
 * fails at the database with SQLSTATE[22001].
 *
 * That is not theoretical. It took production down in a way that was invisible
 * for three days: `2026_08_17_000000_seed_local_template_catalog` seeds 49
 * templates, three of which have a short description over 255 characters, so
 * the migration aborted on Postgres. Everything ordered after it — including
 * `2026_08_18_000000_add_form_document_type_to_ai_form_completions_table` —
 * never ran, and "upload a paper form, get a digital one" returned a 500 for
 * every user who tried it, because the `type` check constraint had never been
 * widened to allow `form_document`.
 *
 * The tests did not catch it because they run on SQLite, which ignores
 * `varchar` lengths entirely. See the guard in
 * `tests/Feature/Templates/SeededTemplateCatalogFitsSchemaTest.php`.
 *
 * ## Why `text` rather than `varchar(1000)`
 *
 * So there is one source of truth for the limit. A second, different limit in
 * the schema is what caused this, and `varchar(1000)` would simply move the
 * same trap to 1,001 characters. Validation states the product rule; the column
 * stores what validation allowed. `description` on this table is already `text`
 * for the same reason.
 *
 * ## Why this migration is dated before the one it unblocks
 *
 * Laravel runs pending migrations in filename order. The seed migration has
 * never completed in production, so it is still pending — a fix dated after it
 * would never be reached, because the seed would abort the batch first. Dating
 * this one earlier is what makes the batch able to get past it.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('templates', function (Blueprint $table) {
            $table->text('short_description')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Truncate before narrowing, or rows written under the wider column
        // make this fail. Reversing to a limit the application never agreed to
        // is lossy by nature; this at least makes it deterministic.
        if (Schema::hasTable('templates')) {
            $driver = Schema::getConnection()->getDriverName();

            if ($driver === 'pgsql' || $driver === 'mysql' || $driver === 'mariadb') {
                \Illuminate\Support\Facades\DB::statement(
                    'UPDATE templates SET short_description = LEFT(short_description, 255) WHERE short_description IS NOT NULL'
                );
            }
        }

        Schema::table('templates', function (Blueprint $table) {
            $table->string('short_description')->nullable()->change();
        });
    }
};
