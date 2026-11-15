<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What each email actually said.
 *
 * The ledger recorded that a message existed, to whom, and what happened to it,
 * but never a word of its contents — so "what did we send her?" was answerable
 * only by reading the source of whatever produced it, and not at all for mail
 * whose wording depends on runtime data. Support cannot work from a subject
 * line.
 *
 * A separate table rather than two columns on `email_messages`, for three
 * reasons. The bodies are one to two orders of magnitude larger than the rows
 * they belong to, and `email_messages` is scanned constantly by the log, the
 * summary rates and the automation dashboards — none of which ever want this
 * data on the page. They are the only part of the ledger that holds message
 * contents, so keeping them behind a join is what lets them be dropped, or not
 * captured at all, without touching the rest. And the foreign key cascades, so
 * ledger pruning takes the bodies with it without needing to know they exist.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_message_bodies', function (Blueprint $table) {
            $table->id();

            // One body per message, enforced here rather than by convention:
            // the send path can fire more than once for a queued message and
            // must not be able to accumulate copies of a large blob.
            $table->foreignId('email_message_id')
                ->unique()
                ->constrained('email_messages')
                ->cascadeOnDelete();

            $table->longText('html')->nullable();
            $table->longText('text')->nullable();

            // Whether what is stored is the whole message. A preview silently
            // cut off in the middle is worse than one that says it was cut off.
            $table->boolean('truncated')->default(false);

            // The size of the original, before any truncation. Kept so the
            // cost of this table can be reasoned about from the data rather
            // than estimated.
            $table->unsignedInteger('bytes')->default(0);

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_message_bodies');
    }
};
