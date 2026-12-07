<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio: the forecast of a plan — the grades an engine dry run
 * gave a sample of the forms in scope, for the plan hash it was made for.
 * Additive only.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('studio_runs', function (Blueprint $table) {
            $table->jsonb('forecast')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('studio_runs', function (Blueprint $table) {
            $table->dropColumn('forecast');
        });
    }
};
