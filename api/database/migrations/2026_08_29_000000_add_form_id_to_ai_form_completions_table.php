<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Tie AI requests to the form they created or edited.
 *
 * Nullable because whole-form generation happens before the form exists. The
 * create endpoint attaches those deferred completions when the first save
 * succeeds; edit-time requests can write the form id immediately.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->foreignId('form_id')
                ->nullable()
                ->after('user_id')
                ->constrained('forms')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('form_id');
        });
    }
};
