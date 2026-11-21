<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Conversion tracking.
 *
 * A journey that sends is not a journey that works. The dunning ladder is only
 * worth running if people pay; the "your form has no responses" nudge is only
 * worth sending if forms then get responses. Open and click rates measure
 * whether the email was interesting, which is a different and much weaker
 * question — and since Apple's Mail Privacy Protection inflates opens, it is
 * also a question the numbers answer badly.
 *
 * The goal is expressed as one of the events the bus already dispatches, so
 * nothing new has to be instrumented: the same `subscription.payment_recovered`
 * that ends a dunning run also closes it as converted.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('email_automations', function (Blueprint $table) {
            // A trigger key from EmailTriggerRegistry. Null means this journey
            // does not claim to cause anything measurable, which is honest for
            // something like a welcome email.
            $table->string('goal_event')->nullable()->index()->after('exit_events');

            // How long after the last email the goal still counts as caused by
            // it. Beyond this the credit belongs to something else — attributing
            // a payment three months later to a dunning email is how reporting
            // starts lying.
            $table->unsignedInteger('goal_window_hours')->nullable()->after('goal_event');
        });

        Schema::table('email_automation_runs', function (Blueprint $table) {
            $table->timestamp('converted_at')->nullable()->after('completed_at');
            $table->string('conversion_event')->nullable()->after('converted_at');

            // Reporting reads "converted runs for this automation in this
            // period", which is exactly this index.
            $table->index(['email_automation_id', 'converted_at']);
        });

        Schema::table('email_messages', function (Blueprint $table) {
            // Stamped on the specific message credited with the conversion, so
            // the per-step funnel can say which step did the work rather than
            // only that the journey as a whole did.
            $table->timestamp('converted_at')->nullable()->after('first_clicked_at');
        });
    }

    public function down(): void
    {
        Schema::table('email_automations', function (Blueprint $table) {
            $table->dropColumn(['goal_event', 'goal_window_hours']);
        });

        Schema::table('email_automation_runs', function (Blueprint $table) {
            $table->dropIndex(['email_automation_id', 'converted_at']);
            $table->dropColumn(['converted_at', 'conversion_event']);
        });

        Schema::table('email_messages', function (Blueprint $table) {
            $table->dropColumn('converted_at');
        });
    }
};
