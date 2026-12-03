<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('form_submission_file_deletions', function (Blueprint $table): void {
            $table->string('kind', 32)->default('file');
        });
    }

    public function down(): void
    {
        Schema::table('form_submission_file_deletions', function (Blueprint $table): void {
            $table->dropColumn('kind');
        });
    }
};
