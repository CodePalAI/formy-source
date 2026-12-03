<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->timestamp('no_responses_2d_checked_at')->nullable();
        });

        // Existing forms must not receive a newly introduced onboarding reminder.
        DB::table('forms')->update(['no_responses_2d_checked_at' => now()]);
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('no_responses_2d_checked_at');
        });
    }
};
