<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio: when a run's completion email was sent, so a retry of the
 * queued send never sends it twice (SendStudioRunCompletedMail). Additive only.
 */
return new class () extends Migration {
    public function up(): void
    {
        // As add_hidden_at_to_studio_history: give up after five seconds rather
        // than wait behind a long transaction with every query on the table.
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::table('studio_runs', function (Blueprint $table) {
            $table->timestamp('notified_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('studio_runs', function (Blueprint $table) {
            $table->dropColumn('notified_at');
        });
    }
};
