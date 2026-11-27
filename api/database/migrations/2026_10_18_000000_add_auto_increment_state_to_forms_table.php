<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Running numbers can carry a prefix and padding, and the owner can move the
 * counter. This records which formats were last checked against the stored
 * responses and from which number on every number is free, so numbering a
 * response does not have to read the form's responses again until the formats
 * or the counter change (App\Service\Forms\AutoNumber\AutoNumberSeries).
 *
 * Operational state beside `auto_increment_sequence`, not part of the form's
 * definition: writing it never advances `definition_revision`. Null means "not
 * checked yet", which costs one scan on the next numbered response.
 */
return new class () extends Migration {
    public function up(): void
    {
        if (! Schema::hasColumn('forms', 'auto_increment_state')) {
            Schema::table('forms', function (Blueprint $table) {
                $table->json('auto_increment_state')->nullable();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('forms', 'auto_increment_state')) {
            Schema::table('forms', function (Blueprint $table) {
                $table->dropColumn('auto_increment_state');
            });
        }
    }
};
