<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Why each person did or did not get each recovery email.
 *
 * The ledger already records every message we sent. This records the decisions
 * — including the ones that produced no message at all, which is the larger and
 * more useful half. An operator looking at a stuck customer needs to know that
 * the reminder was held because the person was in the editor at the time, and
 * no amount of reading a table of sent mail will ever tell them that.
 *
 * Written at the moment of the decision, never reconstructed. State that has
 * moved on since produces a plausible story rather than the truth, and a
 * plausible story is worse than no story because it will be believed.
 *
 * `repeat_count` is what keeps this from becoming a firehose. A run that defers
 * every five minutes because somebody left a tab open would otherwise write
 * three hundred identical rows a day; instead the same verdict collapses into
 * one row that counts how many times it was reached and when it was last
 * reconsidered.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_journey_events', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();

            // Whose journey. Cascades: this history is about a person, and when
            // the person is erased there is nothing here worth keeping.
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();

            // What produced the decision. All nullable — a decision can be made
            // before any run exists (nothing was ever scheduled, and that is
            // itself the answer an operator is looking for).
            $table->foreignId('automation_id')->nullable()->constrained('email_automations')->nullOnDelete();
            $table->foreignId('automation_run_id')->nullable()->constrained('email_automation_runs')->nullOnDelete();

            // The message this decision produced, when it produced one. A link
            // rather than a copy: delivery, opens, bounces and clicks already
            // live on the ledger row and must not be duplicated here, where
            // they would immediately start drifting from it.
            $table->foreignId('email_message_id')->nullable()->constrained('email_messages')->nullOnDelete();

            // Which slot this was about, and where in the funnel the person
            // stood when we decided. Denormalised strings rather than foreign
            // keys so the history stays readable after a journey is deleted.
            $table->string('purpose', 40)->nullable();
            $table->string('stage', 40)->nullable();
            $table->unsignedTinyInteger('ordinal')->nullable();

            // send | defer | skip | exit | attention
            $table->string('decision', 20);

            // The machine-readable "why". Translated for display, so the
            // phrasing can be improved without rewriting history.
            $table->string('reason', 60)->nullable();

            // automatic | manual — did the engine decide this, or a person?
            $table->string('channel', 20)->default('automatic');

            // The admin responsible, for manual sends and operator pauses.
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();

            // When this might become sendable. Null when it never will, which
            // is the difference the console has to draw between "waiting" and
            // "over".
            $table->timestamp('next_eligible_at')->nullable();

            // Safe-to-display detail: a form title, a count, a template key.
            // Never a token, a signed URL or a recipient address.
            $table->json('context')->nullable();

            // Which version of the rules produced this. Without it, a journey
            // read after a policy change is silently reinterpreted under rules
            // that did not exist when the decision was made.
            $table->unsignedSmallInteger('policy_version')->default(1);

            $table->timestamp('occurred_at');

            // Set when the identical verdict is reached again. See the note
            // above about the firehose.
            $table->timestamp('last_occurred_at')->nullable();
            $table->unsignedInteger('repeat_count')->default(1);

            $table->timestamps();

            // The console's only real query: one person's history, newest
            // first.
            $table->index(['user_id', 'occurred_at'], 'email_journey_user_time_idx');

            // The per-run view, and what the recorder reads to decide whether a
            // verdict is a repeat of the last one.
            $table->index(['automation_run_id', 'occurred_at'], 'email_journey_run_time_idx');

            // "Show me everyone currently held for this reason" — the query
            // that turns a stuck cohort into a list an operator can act on.
            $table->index(['purpose', 'decision', 'occurred_at'], 'email_journey_purpose_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_journey_events');
    }
};
