<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lets a signing step reach its recipient over WhatsApp or SMS.
 *
 * Email stays required and stays the identity. The channel chosen here decides
 * only how the *invitation* travels, for three reasons that are easy to lose:
 * the identity OTP is an email OTP, the outcome announcement goes to everyone
 * who took part whether or not they were messaged, and the evidence record is
 * keyed on the address. Making email optional would fork all three.
 *
 * It also guarantees a fallback. A phone that turns out to be unreachable
 * degrades to the email we already hold, instead of stalling the chain on a
 * participant nobody can contact.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('form_signing_steps', function (Blueprint $table) {
            // email | sms | whatsapp. Existing rows keep today's behaviour.
            $table->string('delivery_channel', 20)
                ->default('email')
                ->after('assigned_locale');

            // Stored E.164, normalised on the way in. Nullable because it is
            // only meaningful for the non-email channels.
            $table->string('assigned_phone', 32)
                ->nullable()
                ->after('delivery_channel');

            // The from_field equivalent for phones: the respondent supplies
            // the number, exactly as they can already supply the address.
            $table->string('assigned_phone_field_id')
                ->nullable()
                ->after('assigned_phone');
        });

        Schema::table('form_submission_participants', function (Blueprint $table) {
            // Snapshotted from the step at creation, like every other rule the
            // participant carries, so changing the form mid-chain cannot
            // redirect a message for someone already in flight.
            $table->string('delivery_channel', 20)
                ->default('email')
                ->after('locale');

            $table->string('phone', 32)
                ->nullable()
                ->after('delivery_channel');
        });
    }

    public function down(): void
    {
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->dropColumn(['delivery_channel', 'assigned_phone', 'assigned_phone_field_id']);
        });

        Schema::table('form_submission_participants', function (Blueprint $table) {
            $table->dropColumn(['delivery_channel', 'phone']);
        });
    }
};
