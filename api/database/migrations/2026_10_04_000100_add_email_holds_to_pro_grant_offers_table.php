<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When a trial email held back by the send window may go.
 *
 * The trial's reminder and "trial ended" emails keep the hours every
 * proactive email keeps (no nights, Shabbat or festivals). The grant still
 * ends on time; only the email waits. These record the hold so the hourly
 * lifecycle run sends it once, after the opening, and writes the hold to the
 * email journey once rather than every hour.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->timestamp('reminder_held_until')->nullable()->after('reminder_sent_at');
            $table->timestamp('ended_email_held_until')->nullable()->after('ended_email_sent_at');
        });
    }

    public function down(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->dropColumn(['reminder_held_until', 'ended_email_held_until']);
        });
    }
};
