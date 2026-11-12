<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Remember which paid capabilities a save removed from this form.
 *
 * `PlanPolicy::coerceProFormFlags()` does not refuse a value the workspace
 * cannot carry — it deletes it from the payload before validation, so the
 * stored form loses its custom CSS, secret fields or redirect for good. The
 * response says so in `plan_strip_warnings`, but the deletion happens on a
 * background autosave: by the time anyone looks, the form is already clean and
 * a second save has nothing left to report. Without somewhere to write it down
 * the fact is gone the moment the response is discarded.
 *
 * Read back filtered against what the workspace can carry *now*, so regaining
 * the plan clears the notice without anything having to write to this column.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->json('plan_stripped_features')
                ->nullable()
                ->after('removed_properties');
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('plan_stripped_features');
        });
    }
};
