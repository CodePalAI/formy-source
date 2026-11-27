<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('journey_contexts', function (Blueprint $table) {
            $table->string('referrer_host', 253)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('journey_contexts', function (Blueprint $table) {
            $table->dropColumn('referrer_host');
        });
    }
};
