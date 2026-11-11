<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('contacts_tour_completed_at')->nullable();
        });

        // Deliberately NOT backfilled, same as the other tours: the guided tour
        // of the address book is brand new, and importing a file and grouping
        // people are exactly the two things long-standing users are most likely
        // to have never found.
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('contacts_tour_completed_at');
        });
    }
};
