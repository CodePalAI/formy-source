<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Splits "what kind of email is this" into the two questions it was always
 * answering at once.
 *
 * `category` decides consent: whether an unsubscribe stops it, whether it
 * carries List-Unsubscribe headers, whether it may be tracked. That is a legal
 * and contractual axis and it is correct as it stands.
 *
 * It was also being used to decide budget and quiet hours, and those depend on
 * a different question entirely: did this person ask for it, did they just do
 * something that earned it, or did we decide to interrupt them? A verification
 * *reminder* is the case that proves the two axes are separate — it must reach
 * somebody who opted out of marketing (so: transactional) and it must still
 * spend budget and respect Shabbat (so: proactive). Under one column that email
 * is unexpressible.
 *
 * Backfill preserves the exact budget semantics the ceiling had before this
 * column existed, so no historical row changes how it counts: governed
 * categories produced by a reactive automation trigger become `reactive`,
 * everything else governed becomes `proactive`, and ungoverned mail becomes
 * `requested`.
 */
return new class extends Migration
{
    /**
     * The trigger list `EmailContactCeiling::REACTIVE_TRIGGERS` held when this
     * migration was written. Inlined rather than referenced, because a
     * migration has to keep describing the past after the constant moves on.
     */
    private const REACTIVE_TRIGGERS = [
        'user.registered',
        'user.activated',
        'user.email_verified',
        'form.created',
        'form.published',
        'form.first_submission',
    ];

    public function up(): void
    {
        Schema::table('email_messages', function (Blueprint $table) {
            $table->string('initiation', 20)->nullable()->after('category');

            // The budget query is "proactive mail to this person since then",
            // which is exactly these three columns in this order.
            $table->index(['user_id', 'initiation', 'created_at'], 'email_messages_initiation_index');
        });

        $this->backfill();
    }

    public function down(): void
    {
        Schema::table('email_messages', function (Blueprint $table) {
            $table->dropIndex('email_messages_initiation_index');
            $table->dropColumn('initiation');
        });
    }

    private function backfill(): void
    {
        $governed = ['lifecycle', 'marketing'];

        DB::table('email_messages')
            ->whereNull('initiation')
            ->whereNotIn('category', $governed)
            ->update(['initiation' => 'requested']);

        $reactiveRunIds = DB::table('email_automation_runs')
            ->join(
                'email_automations',
                'email_automations.id',
                '=',
                'email_automation_runs.email_automation_id'
            )
            ->whereIn('email_automations.trigger_event', self::REACTIVE_TRIGGERS)
            ->select('email_automation_runs.id');

        DB::table('email_messages')
            ->whereNull('initiation')
            ->whereIn('category', $governed)
            ->whereNotNull('email_automation_run_id')
            ->whereIn('email_automation_run_id', $reactiveRunIds)
            ->update(['initiation' => 'reactive']);

        DB::table('email_messages')
            ->whereNull('initiation')
            ->whereIn('category', $governed)
            ->update(['initiation' => 'proactive']);
    }
};
