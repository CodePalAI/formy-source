<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The cut-off before which a user's JWTs no longer authenticate. Null means no
 * cut-off. Set when an OAuth sign-in claims an unverified account, so the
 * sessions whoever registered the address had opened end with it.
 *
 * A nullable column with no default, so Postgres adds it without rewriting
 * the table.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->timestamp('tokens_valid_after')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('tokens_valid_after'));
    }
};
