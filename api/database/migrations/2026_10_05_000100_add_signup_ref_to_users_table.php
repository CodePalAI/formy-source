<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The marketing CTA (`/register?ref=home_hero`) that led to each signup.
 *
 * Every marketing CTA already names itself in the register URL, but nothing
 * kept the name, so the backoffice could not say which CTA produced accounts
 * that activate and pay. The column holds the sanitised value written by
 * SignupRefAttribution: a canonical snake_case ref, `other_recorded` for input
 * outside the allowlist, or `none` when the signup carried no ref. NULL means
 * the signup predates capture (or came from a client that does not send the
 * key) and is reported as `unknown`.
 *
 * There is no backfill. The only earlier trace is the `auth.registered` audit
 * row's template-registration ref, which exists only for template-intent
 * signups through a short allowlist and only within audit retention. Filling
 * those few rows would make pre-capture windows look attributed while every
 * other CTA stayed unknown, biasing exactly the before/after comparison this
 * column exists for.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('signup_ref', 96)->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropIndex(['signup_ref']);
            $table->dropColumn('signup_ref');
        });
    }
};
