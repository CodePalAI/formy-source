<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('bulk_sends', function (Blueprint $table): void {
            $table->unsignedBigInteger('form_revision')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('bulk_sends', function (Blueprint $table): void {
            $table->dropColumn('form_revision');
        });
    }
};
