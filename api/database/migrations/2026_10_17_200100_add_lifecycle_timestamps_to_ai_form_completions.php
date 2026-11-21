<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When an AI job started work and when it finished.
 *
 * `created_at` is when the request was accepted and `updated_at` moves with
 * every later write - a refund, a retention purge, linking the form - so
 * neither says how long an author waited, or how much of that was the queue.
 * Set by the model on the status change; see AiFormCompletion::booted().
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropColumn(['started_at', 'finished_at']);
        });
    }
};
