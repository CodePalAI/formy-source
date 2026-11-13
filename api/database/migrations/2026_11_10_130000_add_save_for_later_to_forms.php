<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * "שמירה והמשך אחר כך": a respondent saves their answers on the server and
 * gets an emailed link that reopens them on any device.
 *
 * On by default. Nothing is stored until a respondent asks for the link, the
 * action is offered only on long forms whose owner's plan includes partial
 * responses, privacy presets mask it off, and the owner can switch it off per
 * form. A constant default, so Postgres adds the column without rewriting
 * the table.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table): void {
            $table->boolean('save_for_later')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('forms', fn (Blueprint $table) => $table->dropColumn('save_for_later'));
    }
};
