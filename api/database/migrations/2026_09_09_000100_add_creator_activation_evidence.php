<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        // Neither legacy published_at nor submission created_at establishes
        // when these transitions happened. Deliberately do not backfill.
        Schema::table('forms', function (Blueprint $table) {
            $table->timestamp('publication_observed_at')->nullable();
        });
        Schema::table('form_submissions', function (Blueprint $table) {
            $table->timestamp('completed_at')->nullable();
            $table->index(['form_id', 'completed_at']);
        });
    }

    public function down(): void
    {
        Schema::table('form_submissions', function (Blueprint $table) {
            $table->dropIndex(['form_id', 'completed_at']);
            $table->dropColumn('completed_at');
        });
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('publication_observed_at');
        });
    }
};
