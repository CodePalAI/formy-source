<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Ties a sent email back to the journey that produced it.
 *
 * Without this the ledger can say "we sent the day-3 dunning email" but not
 * "…because this subscription entered dunning on the 4th and had not paid by
 * the 7th". The run holds the reasoning; the message holds the outcome; this
 * column is the join between the two, and it is what makes the per-step funnel
 * on the automation screen possible at all.
 *
 * Nullable and set null on delete: most mail — password resets, verification —
 * has no automation behind it, and deleting an automation must not delete the
 * record of what it sent.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('email_messages', function (Blueprint $table) {
            $table->foreignId('email_automation_run_id')
                ->nullable()
                ->after('user_id')
                ->constrained('email_automation_runs')
                ->nullOnDelete();

            $table->index('email_automation_run_id', 'email_messages_run_idx');
        });
    }

    public function down(): void
    {
        Schema::table('email_messages', function (Blueprint $table) {
            $table->dropIndex('email_messages_run_idx');
            $table->dropConstrainedForeignId('email_automation_run_id');
        });
    }
};
