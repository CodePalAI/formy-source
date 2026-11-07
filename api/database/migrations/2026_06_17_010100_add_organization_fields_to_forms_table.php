<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Dashboard redesign — favourites + folders on forms.
 *
 *  - `pinned_at`  : nullable timestamp. Non-null means the form is a favourite
 *                   and is surfaced first in the dashboard list. Storing a
 *                   timestamp (rather than a bool) lets us order favourites by
 *                   when they were pinned.
 *  - `folder_id`  : nullable FK to `folders`. A form belongs to at most one
 *                   folder; deleting the folder nulls this back to "no folder".
 *
 * Both default to null so every existing form keeps its current behaviour
 * (unpinned, no folder) and the dashboard ordering is unchanged on rollout.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->timestamp('pinned_at')->nullable()->after('published_at');
            $table->foreignId('folder_id')->nullable()->after('pinned_at')
                ->constrained('folders')
                ->nullOnDelete();

            $table->index(['workspace_id', 'pinned_at']);
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropConstrainedForeignId('folder_id');
            $table->dropIndex(['workspace_id', 'pinned_at']);
            $table->dropColumn('pinned_at');
        });
    }
};
