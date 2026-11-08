<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Formy — let a version remember which bulk run created it.
 *
 * Version history has always been per form, which is the right shape for an
 * editor undoing their own edit. It is the wrong shape for the change this
 * column exists to reverse: one find & replace across an entire archive, where
 * "undo" means every form that run touched and nothing else.
 *
 * Without a batch marker the only way to reverse such a run is to open each
 * form and restore it by hand, which for the archives this feature was built
 * for is several hundred manual restores — not an undo anybody would attempt.
 *
 * Null for every version written by a person editing one form, which is, and
 * will remain, the overwhelming majority of rows.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('form_versions', function (Blueprint $table) {
            $table->string('batch_id')->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('form_versions', function (Blueprint $table) {
            $table->dropIndex(['batch_id']);
            $table->dropColumn('batch_id');
        });
    }
};
