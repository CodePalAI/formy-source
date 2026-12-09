<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('form_builder_tour_completed_at')->nullable();
        });

        // Deliberately NOT backfilled, same as the dashboard tour: the guided
        // builder tour is brand new, so existing users should also get to see
        // it once the next time they open the editor.
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('form_builder_tour_completed_at');
        });
    }
};
