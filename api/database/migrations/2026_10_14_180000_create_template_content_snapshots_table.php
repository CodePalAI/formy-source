<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Prior values of template content columns, written by
 * `formy:apply-template-content` before it changes a row, so that
 * `--rollback` can put them back. `columns` maps each changed column to the
 * value that was stored, exactly as the database returned it.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('template_content_snapshots', function (Blueprint $table) {
            $table->id();
            // No foreign key: a snapshot is a record of what was there and
            // should neither block nor vanish with a template delete.
            $table->unsignedBigInteger('template_id');
            $table->string('slug');
            $table->string('source');
            $table->json('columns');
            $table->timestamp('created_at')->nullable();

            $table->index(['source', 'template_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('template_content_snapshots');
    }
};
