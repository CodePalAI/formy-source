<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Query\Expression;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Endings that depend on the answer.
 *
 * A form had exactly one way to finish: `submitted_text` for everyone, or
 * `redirect_url` for everyone. An author who wanted a qualified lead to see a
 * booking link and everybody else a plain thank-you had to build two forms and
 * hope the right people found the right one.
 *
 * Each rule is `{conditions, action, submitted_text|redirect_url}` and they are
 * read in order, first match winning. An empty array is every form that exists
 * today: nothing matches, so the single configured ending is used exactly as
 * before.
 */
return new class () extends Migration {
    public function up(): void
    {
        $driver = DB::getDriverName();

        Schema::table('forms', function (Blueprint $table) use ($driver) {
            if ($driver === 'mysql') {
                $table->jsonb('ending_rules')->default(new Expression('(JSON_ARRAY())'));
            } else {
                $table->jsonb('ending_rules')->default('[]')->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('ending_rules');
        });
    }
};
