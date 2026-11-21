<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('dashboard_tour_completed_at')->nullable();
        });

        // Deliberately NOT backfilled: the guided dashboard tour is brand new, so
        // existing users should also get to see it once. Backfill with
        // `DB::table('users')->update([...now()])` here if that ever changes.
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('dashboard_tour_completed_at');
        });
    }
};
