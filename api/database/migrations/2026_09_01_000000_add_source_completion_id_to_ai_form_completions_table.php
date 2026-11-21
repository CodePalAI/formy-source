<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Link a generation to the document read it was built from.
 *
 * Importing a paper form was two metered actions - one to read the scan, one to
 * build the form from what was read - for a single thing the author asked for.
 * On the Free tier's ten that is five imports, not ten, and nothing said so.
 *
 * A generation that carries a `source_completion_id` rides on the read that was
 * already paid for and is not charged again. The column therefore doubles as
 * the record of *why* a completion has no charge behind it, which is what
 * `RefundsFailedAiGeneration` reads before giving anything back.
 *
 * The unique index is the part that matters: it is what stops one paid read
 * from being replayed into any number of free generations. Two concurrent
 * requests naming the same read cannot both insert, so the guarantee does not
 * depend on the check in `AiGenerateFormRequest` winning a race.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->foreignId('source_completion_id')
                ->nullable()
                ->after('form_id')
                ->constrained('ai_form_completions')
                ->nullOnDelete();

            $table->unique('source_completion_id');
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropUnique(['source_completion_id']);
            $table->dropConstrainedForeignId('source_completion_id');
        });
    }
};
