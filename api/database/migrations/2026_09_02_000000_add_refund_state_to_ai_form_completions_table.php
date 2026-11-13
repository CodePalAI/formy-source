<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Record that a generation was given back.
 *
 * Two refunds exist: a job that failed on our side, and a chat turn that
 * changed nothing. Until now both were invisible — the allowance counter went
 * down and no row said why. That has three costs.
 *
 * A customer disputing their usage cannot be answered, because the count is a
 * running total with no history behind it. Nobody can tell how often the
 * "nothing happened" refund fires, which is the number that says whether the
 * assistant is doing its job. And the guard against refunding one generation
 * twice was a property on the job object, which only holds while that object
 * is in memory: a retried job is a new instance and the guard resets.
 *
 * A timestamp on the row fixes all three, and makes the double refund
 * impossible rather than merely guarded against.
 *
 * The reason stored beside it is not decoration. Only the "nothing happened"
 * refund is capped, because only that one is a cost the owner can choose to go
 * on incurring. A refund for our own outage must not count against that cap —
 * otherwise a bad afternoon on the provider's side spends an allowance the
 * owner never used, and they start paying for questions because we broke.
 * Keeping the two apart is what lets the cap count the right one.
 *
 * This file was renamed after an earlier version of it shipped only the
 * timestamp. Any environment that ran it under the old name has the timestamp
 * column already and would see this as a new migration, so every step checks
 * before it acts and the rows already stamped are read as the outage refund
 * they were — the reading that cannot cost anyone an allowance they did not
 * spend.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            if (! Schema::hasColumn('ai_form_completions', 'refunded_at')) {
                $table->timestamp('refunded_at')->nullable()->after('source_completion_id');
            }

            if (! Schema::hasColumn('ai_form_completions', 'refund_reason')) {
                $table->string('refund_reason', 32)->nullable()->after('refunded_at');
            }

            // Serves the cap: one owner's no-change refunds inside one month.
            $table->index(['user_id', 'refund_reason', 'created_at'], 'ai_form_completions_refund_cap_index');
        });

        // The older index, if this is an upgrade rather than a first run.
        if ($this->hasIndex('ai_form_completions_user_id_refunded_at_index')) {
            Schema::table('ai_form_completions', function (Blueprint $table) {
                $table->dropIndex('ai_form_completions_user_id_refunded_at_index');
            });
        }

        // Rows stamped before the reason existed. Reading them as no-change
        // would charge those owners for questions they are owed; reading them
        // as our failure costs nobody anything. Take the reading that is safe
        // to be wrong about. Written literally rather than through the model
        // constant, because a migration has to keep meaning what it meant on
        // the day it ran.
        DB::table('ai_form_completions')
            ->whereNotNull('refunded_at')
            ->whereNull('refund_reason')
            ->update(['refund_reason' => 'failure']);
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropIndex('ai_form_completions_refund_cap_index');
            $table->dropColumn(['refund_reason', 'refunded_at']);
        });
    }

    private function hasIndex(string $name): bool
    {
        return collect(Schema::getIndexes('ai_form_completions'))
            ->contains(fn ($index) => ($index['name'] ?? null) === $name);
    }
};
