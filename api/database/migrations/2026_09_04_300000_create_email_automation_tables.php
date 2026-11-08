<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Automations: the replacement for the Make.com scenarios.
 *
 * A Make.com scenario is a webhook that fires an email. That is enough right
 * up until somebody asks "did she get the day-3 reminder", "why did he get two
 * of these", or "stop chasing people who already paid" — and then it is
 * nothing, because there is no record on our side that a scenario ever ran.
 *
 * The three tables here are what turns a fire-and-forget webhook into
 * something answerable:
 *
 *  - `email_automations` is the journey, editable without a deploy.
 *  - `email_automation_steps` is what it does, in order.
 *  - `email_automation_runs` is one row per entity that entered it, which is
 *    the row that answers all three questions above.
 *
 * The run is what makes this safe. A sweep that dispatches a job can double-
 * send if it runs twice; a sweep that opens a run cannot, because the run's
 * dedupe key is unique in the database.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_automations', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();

            $table->string('key')->unique();
            $table->string('name');
            $table->text('description')->nullable();

            // Which trigger enrols someone. Validated against
            // EmailTriggerRegistry rather than constrained here, because the
            // catalog is code and a foreign key to code is a fiction.
            $table->string('trigger_event')->index();

            /*
             * Narrowing within a trigger.
             *
             * The activation sweep fires one event with a `reason` of
             * `didnt_verify` or `didnt_create_form`, and those are two
             * different emails. Filters let that be two automations over one
             * trigger instead of two near-identical triggers.
             */
            $table->json('trigger_filters')->nullable();

            /*
             * Events that cancel a run in flight.
             *
             * This is the feature Make.com structurally cannot have. Dunning
             * day-3 and day-7 must not arrive after the customer has paid, and
             * the only way to know that is to be holding a run that a
             * `subscription.payment_recovered` event can find and close.
             */
            $table->json('exit_events')->nullable();

            /*
             * Whether the same subject may enter twice.
             *
             * `once` is the default because the failure people notice is the
             * duplicate, not the miss.
             */
            $table->string('reentry_policy')->default('once');

            // Overrides the global quiet-hours window, per automation. Dunning
            // may reasonably want a narrower one than a marketing nudge.
            $table->json('quiet_hours')->nullable();

            /*
             * draft → shadow → active.
             *
             * `shadow` is the state that makes the Make.com cutover safe: the
             * automation enrols, evaluates and records exactly as if it were
             * live, and stops short of handing anything to the mailer. Running
             * it alongside Make.com for a week turns "we think this matches"
             * into a diff of two recipient lists.
             */
            $table->string('status')->default('draft')->index();

            /*
             * Shipped with the product, and therefore not the admin's to
             * delete. A system automation can be paused — that is the honest
             * way to stop it — but removing the journey that sends password
             * resets should not be one click away.
             */
            $table->boolean('is_system')->default(false);

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('email_automation_steps', function (Blueprint $table) {
            $table->id();
            $table->foreignId('email_automation_id')->constrained()->cascadeOnDelete();

            $table->unsignedInteger('position');
            $table->string('type');

            // Which template a `send` step uses. By key, not id, so exporting an
            // automation to JSON and importing it elsewhere carries meaning.
            $table->string('template_key')->nullable();

            // For `wait`. Minutes rather than a duration string because the
            // scheduler compares against a timestamp and a parser in between is
            // one more thing to get wrong at 3am.
            $table->unsignedInteger('wait_minutes')->nullable();

            /*
             * Re-checked immediately before the step runs, not when the run was
             * opened.
             *
             * This is the whole reason a delayed email can be trusted: a
             * three-day-old decision to send "you have no responses yet" is
             * wrong the moment a response arrives, and Make.com has no way to
             * notice.
             */
            $table->json('conditions')->nullable();

            $table->timestamps();

            $table->unique(['email_automation_id', 'position']);
        });

        Schema::create('email_automation_runs', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('email_automation_id')->constrained()->cascadeOnDelete();

            // The entity the journey is about — a user, a form, a subscription.
            // Polymorphic because "one run per form" and "one run per user" are
            // both real, and collapsing them onto the user would make two forms
            // with no responses share a single run.
            $table->nullableMorphs('subject');

            // Denormalised from the subject so the console can filter by person
            // without knowing how to resolve every subject type.
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('email')->nullable()->index();

            $table->string('status')->default('active')->index();
            $table->unsignedInteger('current_position')->default(0);

            /*
             * When the engine should look at this run again.
             *
             * Indexed with status because the sweep's only query is "active
             * runs that are due", and that query runs every minute over a table
             * that grows with every enrolment forever.
             */
            $table->timestamp('next_run_at')->nullable();

            // The trigger's payload, frozen at enrolment. Kept so a run can be
            // explained months later even after the subject has changed.
            $table->json('context')->nullable();

            $table->string('exit_reason')->nullable();
            $table->timestamp('completed_at')->nullable();

            /*
             * The idempotency guarantee, in the database rather than in code.
             *
             * Two schedulers, a retried job and a re-delivered webhook all
             * converge on the same key, and the unique index is the only thing
             * that holds under concurrency — an existence check before the
             * insert races with itself.
             */
            $table->string('dedupe_key')->unique();

            $table->timestamps();

            $table->index(['status', 'next_run_at']);
            $table->index(['email_automation_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_automation_runs');
        Schema::dropIfExists('email_automation_steps');
        Schema::dropIfExists('email_automations');
    }
};
