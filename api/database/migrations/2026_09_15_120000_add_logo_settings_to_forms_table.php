<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Query\Expression;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Logo placement settings, mirroring `cover_settings`.
 *
 * The logo was a hard-coded 80px-tall, always-centred image; this column
 * carries the author's size and alignment choices. An empty object keeps the
 * historical rendering, so every existing form is unaffected.
 */
return new class () extends Migration {
    public function up(): void
    {
        $driver = config('database.default');

        Schema::table('forms', function (Blueprint $table) use ($driver) {
            if ($driver === 'mysql') {
                $table->json('logo_settings')->default(new Expression('(JSON_OBJECT())'))->nullable(true);
            } else {
                $table->json('logo_settings')->default('{}')->nullable(true);
            }
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('logo_settings');
        });
    }
};
