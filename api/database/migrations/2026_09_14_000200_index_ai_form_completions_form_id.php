<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Index the column the provenance panel reads on every load.
 *
 * `form_id` arrived as a `foreignId()->constrained()`, which on Postgres
 * creates the constraint and no index — the referencing side is not indexed
 * automatically the way MySQL does it. Both halves of the admin panel filter on
 * it (`where form_id = ?` for the recorded history, `where form_id is null` for
 * the candidate scan), so each read was a sequential scan of the whole table.
 *
 * `user_id` is deliberately not touched: it is already the leading column of
 * `ai_form_completions_refund_cap_index`, which Postgres can use for the
 * `whereIn('user_id', ...)` in the candidate scan.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->index('form_id', 'ai_form_completions_form_id_index');
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropIndex('ai_form_completions_form_id_index');
        });
    }
};
