<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->uuid('journey_context_version')->nullable();
        });
        Schema::table('journey_visits', function (Blueprint $table) {
            $table->uuid('form_version')->nullable();
        });
        DB::table('forms')->where('privacy_preset', 'protected')
            ->orWhere(fn ($query) => $query->whereNotNull('password')->whereNotIn('password', ['', '0']))
            ->update(['journey_context_version' => (string) Str::uuid()]);
    }

    public function down(): void
    {
        Schema::table('journey_visits', fn (Blueprint $table) => $table->dropColumn('form_version'));
        Schema::table('forms', fn (Blueprint $table) => $table->dropColumn('journey_context_version'));
    }
};
