<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        // An optional step is skipped when the form field that addresses it is
        // left blank. Every existing step keeps today's behaviour: a blank
        // address still refuses to start the round.
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->boolean('is_optional')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->dropColumn('is_optional');
        });
    }
};
