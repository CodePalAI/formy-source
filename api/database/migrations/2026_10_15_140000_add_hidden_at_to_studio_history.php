<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio: rehearsal history can be hidden from the lists a person
 * sees ("בקשות קודמות", the chat history) without deleting anything; see
 * studio:prune-history. Additive only.
 */
return new class () extends Migration {
    public function up(): void
    {
        // Adding a nullable column is instant, but needs the table to itself
        // for a moment: behind a long transaction (a run's items being
        // inserted) it would wait, and every query on the table with it.
        // Give up after five seconds instead; a failed deploy can be retried.
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::table('studio_runs', function (Blueprint $table) {
            $table->timestamp('hidden_at')->nullable();
        });
        Schema::table('studio_conversations', function (Blueprint $table) {
            $table->timestamp('hidden_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('studio_runs', function (Blueprint $table) {
            $table->dropColumn('hidden_at');
        });
        Schema::table('studio_conversations', function (Blueprint $table) {
            $table->dropColumn('hidden_at');
        });
    }
};
