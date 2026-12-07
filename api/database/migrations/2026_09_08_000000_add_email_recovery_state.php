<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The two pieces of state the recovery nudges need before they can exist.
 *
 * `recovery_purpose` is what makes a journey answerable to the recovery rules
 * at all. An automation without it behaves exactly as it does today — the
 * column is how a journey opts *in* to slot accounting, contact ceilings and
 * the manual-send handshake, so nothing that predates recovery changes
 * behaviour when this runs.
 *
 * `email_recovery_paused_at` is the per-person off switch. The policy already
 * has a global one, but "stop emailing this particular customer, they have
 * asked us twice" is a different and far more common instruction, and today the
 * only way to honour it is to suppress every email Formy sends them, including
 * the password reset they will need next week.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('email_automations', function (Blueprint $table) {
            // Nullable and unindexed on purpose: a handful of journeys carry a
            // purpose, and they are looked up by key, never scanned by this.
            $table->string('recovery_purpose', 40)->nullable()->after('trigger_filters');
        });

        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('email_recovery_paused_at')->nullable()->after('last_seen_at');

            // Who to ask about it. Nulled rather than cascaded on delete: the
            // pause outlives the admin who set it, and losing the pause because
            // somebody left the company is the wrong failure.
            $table->foreignId('email_recovery_paused_by')->nullable()->after('email_recovery_paused_at')
                ->constrained('users')->nullOnDelete();

            $table->string('email_recovery_paused_reason', 200)->nullable()->after('email_recovery_paused_by');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('email_recovery_paused_by');
            $table->dropColumn(['email_recovery_paused_at', 'email_recovery_paused_reason']);
        });

        Schema::table('email_automations', function (Blueprint $table) {
            $table->dropColumn('recovery_purpose');
        });
    }
};
