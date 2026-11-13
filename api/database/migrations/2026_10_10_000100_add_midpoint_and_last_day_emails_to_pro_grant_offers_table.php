<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The trial's halfway check-in and its last-day reminder.
 *
 * The trial already had its start, a reminder three days out and the "it
 * ended" email. These record the two that were missing, each sent once, and
 * the send-window hold each may sit under, exactly as the reminder does.
 * Trials only; a staff gift never gets them.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->timestamp('midpoint_sent_at')->nullable()->after('accepted_at');
            $table->timestamp('midpoint_held_until')->nullable()->after('midpoint_sent_at');
            $table->timestamp('last_day_sent_at')->nullable()->after('reminder_held_until');
            $table->timestamp('last_day_held_until')->nullable()->after('last_day_sent_at');
        });
    }

    public function down(): void
    {
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->dropColumn(['midpoint_sent_at', 'midpoint_held_until', 'last_day_sent_at', 'last_day_held_until']);
        });
    }
};
