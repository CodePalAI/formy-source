<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * "Is this person at the keyboard right now?"
 *
 * Deliberately not `last_seen_at`. That column answers a different question —
 * has this account made an API request in the last month — and it is throttled
 * to fifteen minutes, bumped by background polling, and used by the retention
 * charts. Reusing it here would mean the recovery mail treats a tab left open
 * overnight as a person working, and would also change what the analytics mean
 * the moment we started writing to it more often.
 *
 * This column has one job: stop us emailing "need a hand getting started?" to
 * somebody who is, at that moment, typing into the form editor. It is written
 * only from a deliberate browser signal, and it is best-effort by construction —
 * a closed laptop reports nothing, so its absence is never taken as proof that
 * somebody is away.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('last_present_at')->nullable()->after('last_seen_at');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('last_present_at');
        });
    }
};
