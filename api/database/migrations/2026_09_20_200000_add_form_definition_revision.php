<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->unsignedBigInteger('definition_revision')->default(1);
        });
        Schema::table('form_versions', function (Blueprint $table) {
            $table->unsignedBigInteger('definition_revision')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('form_versions', fn (Blueprint $table) => $table->dropColumn('definition_revision'));
        Schema::table('forms', fn (Blueprint $table) => $table->dropColumn('definition_revision'));
    }
};
