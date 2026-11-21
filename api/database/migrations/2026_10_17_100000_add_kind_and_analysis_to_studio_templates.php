<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Document Studio templates of three kinds: a Word file the organisation
 * already prints on (analysed by the engine into pages and labelled parts,
 * with the region a new form's content goes into), a quick template built
 * from a few fields, and Formy's neutral one. Additive only: a template from
 * before has no kind (it reads as a quick one), is ready, and keeps its
 * settings and base file exactly as they were.
 */
return new class () extends Migration {
    public function up(): void
    {
        // Adding a column with a constant default is instant, but needs the
        // table to itself for a moment; give up after five seconds rather
        // than wait behind a long transaction. A failed deploy can be retried.
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SET LOCAL lock_timeout = '5s'");
        }

        Schema::table('studio_templates', function (Blueprint $table) {
            // word | quick | formy; null for a template made before kinds.
            $table->string('kind', 16)->nullable();
            // analyzing | ready | failed
            $table->string('status', 16)->default('ready');
            // The Word file as it was uploaded (DOC or DOCX); `base_docx_path` is the DOCX sent to the engine.
            $table->string('source_path', 1024)->nullable();
            $table->string('source_format', 8)->nullable();
            // Pages, labelled parts, the suggested region, warnings.
            $table->jsonb('analysis')->nullable();
            // Where a new form's content goes: {page, box} or {part_id, page, box}.
            $table->jsonb('content_region')->nullable();
            // Hebrew, when the analysis failed.
            $table->string('error', 1000)->nullable();
            $table->string('thumbnail_path', 1024)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('studio_templates', function (Blueprint $table) {
            $table->dropColumn(['kind', 'status', 'source_path', 'source_format', 'analysis', 'content_region', 'error', 'thumbnail_path']);
        });
    }
};
