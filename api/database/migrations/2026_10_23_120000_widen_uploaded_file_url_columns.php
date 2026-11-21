<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The columns that hold the URL of an uploaded image become `text`.
 *
 * An uploaded asset's URL ends in its file name, percent-encoded, and every
 * Hebrew letter of that name is six characters there (`%D7%A7`). A logo named
 * after a long Hebrew file came back as a 309-character URL, and on 2026-10-18
 * the editor's save failed 34 times in a row with SQLSTATE 22001 because
 * `forms.logo_picture` was `varchar(255)` (B-H03). The cover is the same upload
 * and the same column type; a template's image takes the same URLs, pasted.
 *
 * Additive only: `varchar(n)` to `text` is a binary-coercible change, so
 * Postgres updates the catalogue without rewriting the table or its indexes.
 * The lock it takes is brief, but it is the table's own: behind a long
 * transaction it would wait, and every query on `forms` with it, so it gives up
 * after five seconds instead. A failed deploy can be retried.
 *
 * Rolling back narrows the columns again. Postgres refuses that, rather than
 * truncating, once a longer URL has been saved.
 */
return new class () extends Migration {
    public function up(): void
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::table('forms', function (Blueprint $table) {
            $table->text('logo_picture')->nullable()->change();
            $table->text('cover_picture')->nullable()->change();
        });

        Schema::table('templates', function (Blueprint $table) {
            $table->text('image_url')->nullable()->change();
        });
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::table('forms', function (Blueprint $table) {
            $table->string('logo_picture', 255)->nullable()->change();
            $table->string('cover_picture', 255)->nullable()->change();
        });

        Schema::table('templates', function (Blueprint $table) {
            $table->string('image_url', 500)->nullable()->change();
        });
    }
};
