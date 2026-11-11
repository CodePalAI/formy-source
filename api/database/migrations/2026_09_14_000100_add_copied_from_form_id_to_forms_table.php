<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Remember which form a copy was made from.
 *
 * `replicate()` copies columns, so a duplicate carries the source's blocks, its
 * settings, and its wording, but arrives with no idea where any of it came
 * from. The AI history stays with the original — correctly, since the model was
 * never asked about the copy — and the copy therefore reports that it was built
 * by hand. The admin form page can only tell the truth here if the copy knows
 * its own parent.
 *
 * Null on delete rather than cascade: losing the original is not a reason to
 * delete the copy, and "copied from a form that no longer exists" is still
 * better than a dangling id.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->foreignId('copied_from_form_id')
                ->nullable()
                ->after('creator_id')
                ->constrained('forms')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropConstrainedForeignId('copied_from_form_id');
        });
    }
};
