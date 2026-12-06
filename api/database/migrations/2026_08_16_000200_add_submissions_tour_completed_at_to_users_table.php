<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('submissions_tour_completed_at')->nullable();
        });

        // Deliberately NOT backfilled, same as the other two tours: the guided
        // tour of the form's results page is brand new, so existing users should
        // also get to see it once the next time they open a form.
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('submissions_tour_completed_at');
        });
    }
};
