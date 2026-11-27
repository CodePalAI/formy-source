<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The owner's text size for a form: a step on a four-step scale (see
 * Form::TEXT_SIZES), not a pixel value. Every existing form takes `md`, which
 * renders exactly as forms did before the setting existed.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('text_size', 8)->default('md');
        });
    }

    public function down(): void
    {
        Schema::table('forms', fn (Blueprint $table) => $table->dropColumn('text_size'));
    }
};
