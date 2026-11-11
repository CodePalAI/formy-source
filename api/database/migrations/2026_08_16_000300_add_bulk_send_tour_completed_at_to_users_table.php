<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('bulk_send_tour_completed_at')->nullable();
        });

        // Deliberately NOT backfilled, same as the other tours: the guided tour
        // of the bulk send wizard is brand new, so existing users should also
        // get to see it once the next time they open the screen. It is the one
        // screen that spends their money, which makes the case stronger here
        // than anywhere else.
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('bulk_send_tour_completed_at');
        });
    }
};
