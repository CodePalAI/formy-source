<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Who was measured, decided once and never recomputed.
 *
 * A holdout answers one question: does the onboarding journey actually cause
 * activation, or would these people have activated anyway? The only way to
 * answer it is to withhold the optional mail from a randomly chosen slice and
 * compare every assigned account — not the openers, not the clickers.
 *
 * The assignment is stored rather than derived from a hash at read time, and
 * that is the whole point of the table. A hash of the workspace id against a
 * percentage is stable only while the percentage is; raise the holdout from 5%
 * to 10% and a share of the existing accounts silently change arms, taking
 * their already-accrued outcomes with them. The experiment then reports a
 * difference that nobody caused. Written down once, an account stays where it
 * was put.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_holdout_assignments', function (Blueprint $table) {
            $table->id();

            // The workspace, not the user: teammates share forms, share the
            // outcome, and talk to each other. Splitting two colleagues across
            // arms contaminates both.
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();

            // Which experiment. Naming it means a later one can run without
            // inheriting this one's arms, and old rows stay readable instead of
            // being reinterpreted under new rules.
            $table->string('experiment_key', 64);

            $table->string('cohort', 16);

            // When the coin was flipped, which is also when measurement starts
            // for this workspace. Distinct from created_at so a backfill can
            // state the real date rather than the date of the backfill.
            $table->timestamp('assigned_at')->useCurrent();

            $table->timestamps();

            // One assignment per workspace per experiment. Concurrency is
            // settled here rather than by a preceding lookup: two signups in
            // the same workspace can enrol in the same second.
            $table->unique(['workspace_id', 'experiment_key']);

            // The reporting read: every account in one arm of one experiment.
            $table->index(['experiment_key', 'cohort']);
        });

        Schema::table('email_automation_runs', function (Blueprint $table) {
            // Deliberately duplicated from the assignment table. Reporting must
            // be able to say what arm a run belonged to *at the time it ran*,
            // and an assignment read months later cannot promise that if the
            // experiment key or the workspace changed underneath it.
            $table->string('holdout_cohort', 16)->nullable()->after('is_shadow');
        });
    }

    public function down(): void
    {
        Schema::table('email_automation_runs', function (Blueprint $table) {
            $table->dropColumn('holdout_cohort');
        });

        Schema::dropIfExists('email_holdout_assignments');
    }
};
