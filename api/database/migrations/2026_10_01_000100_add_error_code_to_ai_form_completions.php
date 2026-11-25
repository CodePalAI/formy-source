<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Why a generation failed, as a code the client can act on: the provider
     * being unavailable, being busy, or this request not working out. The
     * `error` column keeps the sentence shown to the author.
     */
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->string('error_code', 40)->nullable()->after('error');
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropColumn('error_code');
        });
    }
};
