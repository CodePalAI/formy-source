<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Scheduled send: prepare a batch now, let it go out later.
 *
 * `scheduled_at` is nullable because most batches are still sent immediately,
 * and null is the honest representation of "no schedule" — a sentinel date
 * would make every "is this due?" query wrong at the boundary.
 *
 * The index is on `(status, scheduled_at)` and not on `scheduled_at` alone:
 * the release command asks one question a minute, forever — "which scheduled
 * batches are due" — and that composite is exactly it. Without the status
 * column in the index the scan widens to every batch that ever carried a
 * schedule, including the ones already sent.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('bulk_sends', function (Blueprint $table) {
            $table->timestamp('scheduled_at')->nullable()->after('finished_at');
            $table->index(['status', 'scheduled_at'], 'bulk_sends_status_scheduled_at_index');
        });
    }

    public function down(): void
    {
        Schema::table('bulk_sends', function (Blueprint $table) {
            $table->dropIndex('bulk_sends_status_scheduled_at_index');
            $table->dropColumn('scheduled_at');
        });
    }
};
