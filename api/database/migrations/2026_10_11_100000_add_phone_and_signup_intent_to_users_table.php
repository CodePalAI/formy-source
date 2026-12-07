<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The account's mobile number, and what the person came to Formy to do.
 *
 * `phone` holds E.164 only (App\Services\Messaging\PhoneNumber), so lookups by
 * number are exact. It is indexed for the backoffice search and for the
 * welcome's "was this number already greeted" check.
 *
 * `signup_intent` and `signup_template_slug` are written once, when the
 * account is created (App\Service\Auth\SignupIntentResolver), and choose which
 * tutorial the WhatsApp welcome sends. Nothing backfills existing accounts:
 * they predate the welcome and are never sent one.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('phone', 20)->nullable()->index();
            $table->timestamp('phone_added_at')->nullable();
            $table->string('signup_intent', 20)->nullable()->index();
            $table->string('signup_template_slug', 160)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropIndex(['phone']);
            $table->dropIndex(['signup_intent']);
            $table->dropColumn(['phone', 'phone_added_at', 'signup_intent', 'signup_template_slug']);
        });
    }
};
