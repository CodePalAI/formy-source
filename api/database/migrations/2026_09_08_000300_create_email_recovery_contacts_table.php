<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Who has the right to send this person their next recovery email.
 *
 * The problem is a race with a human on one side of it. An operator looking at
 * a stuck customer clicks "send", while the scheduler — working through its
 * queue in the same minute — arrives at the automatic version of the same
 * message. Both are correct in isolation. Together they are two emails saying
 * the same thing, and the customer draws exactly the conclusion you would
 * expect about how well we know them.
 *
 * A unique row per (user, purpose, ordinal) settles it. Whoever inserts first
 * owns the slot; the other side gets a constraint violation and skips, which is
 * the honest outcome and one it can explain in the journey view.
 *
 * The slot identity is deliberately *not* the template or the automation. An
 * admin who writes their own words about an empty form has used the
 * conversation, whatever copy they used, and the automatic follow-up must not
 * repeat it worse. Keying on template key or automation id would let a copy
 * revision silently reopen a slot that a person already spent.
 *
 * Definite failures leave no row: a send that was refused outright consumed
 * nothing, and the person should still get their message. An *uncertain*
 * handoff keeps its row and is held for review, because the alternative to
 * "somebody looks at this" is guessing, and both guesses are bad — one drops a
 * message silently, the other sends a duplicate.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_recovery_contacts', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();

            $table->foreignId('user_id')->constrained()->cascadeOnDelete();

            // The slot. `purpose` groups the stages that share one budget —
            // an unshared draft and a published form nobody answered are the
            // same conversation, so they draw on the same allowance.
            $table->string('purpose', 40);
            $table->unsignedTinyInteger('ordinal');

            // reserved | sent | uncertain
            $table->string('status', 20)->default('reserved');

            // automatic | manual
            $table->string('channel', 20)->default('automatic');

            // Idempotency for one specific attempt — an admin double-clicking,
            // a retried job. Distinct from the slot: the slot says "this
            // message has been used", this says "this *request* has been
            // answered", and a retry needs the second one to avoid turning a
            // network timeout into a duplicate email.
            $table->string('request_key', 120)->nullable()->unique();

            $table->foreignId('automation_run_id')->nullable()->constrained('email_automation_runs')->nullOnDelete();
            $table->foreignId('automation_step_id')->nullable()->constrained('email_automation_steps')->nullOnDelete();
            $table->foreignId('email_message_id')->nullable()->constrained('email_messages')->nullOnDelete();

            // What was actually sent, denormalised so the journey stays
            // readable after a template is renamed or archived.
            $table->string('template_key', 100)->nullable();

            // Which stage the person was in when this went out, and who sent
            // it if a person did.
            $table->string('stage', 40)->nullable();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();

            // When the reservation was taken. A row still `reserved` long
            // afterwards belongs to a worker that died mid-send; the sweep
            // reclaims it rather than leaving the slot locked forever.
            $table->timestamp('reserved_at');
            $table->timestamp('resolved_at')->nullable();

            $table->string('failure_reason', 60)->nullable();
            $table->json('context')->nullable();

            $table->timestamps();

            // The constraint the whole design rests on.
            $table->unique(['user_id', 'purpose', 'ordinal'], 'email_recovery_slot_unique');

            // "How many has this person had, and how recently" — the input to
            // the daily and weekly ceilings.
            $table->index(['user_id', 'created_at'], 'email_recovery_user_time_idx');

            // The sweep's query: reservations that never resolved.
            $table->index(['status', 'reserved_at'], 'email_recovery_stale_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_recovery_contacts');
    }
};
