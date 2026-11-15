<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio "טופס חדש": a follow-up is applied once. `revision` counts
 * the turns that completed, and a follow-up names the one it was written
 * against; `turns` holds each message's outcome by the client's id, so a
 * message sent again (after "ביטול") is answered from it instead of changing
 * the form twice. Additive only: forms already drafted start at revision 0
 * with no turns, and take their next follow-up as before.
 */
return new class () extends Migration {
    public function up(): void
    {
        // Adding a column with a constant default is instant, but needs the
        // table to itself for a moment; give up after five seconds rather
        // than wait behind a long transaction. A failed deploy can be retried.
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::table('studio_generated_forms', function (Blueprint $table) {
            $table->unsignedInteger('revision')->default(0);
            $table->jsonb('turns')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('studio_generated_forms', function (Blueprint $table) {
            $table->dropColumn(['revision', 'turns']);
        });
    }
};
