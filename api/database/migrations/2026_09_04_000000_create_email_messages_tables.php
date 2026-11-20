<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The ledger: one row for every email Formy hands to a transport.
 *
 * Deliberately not scoped to the new lifecycle engine. Every existing Mailable
 * and Notification is stamped into this table too, so "did the customer get
 * their password reset" stops being a question only the SES console can answer.
 *
 * `dedupe_key` is the idempotency guarantee. A send computes a deterministic
 * key and inserts; the unique index turns a double dispatch — an overlapping
 * scheduler run, a retried job, a re-delivered provider event — into a
 * swallowed conflict rather than a second email in someone's inbox. This is
 * strictly stronger than the `*_checked_at` marker columns it will replace,
 * because the marker is written by the *caller* and can drift from what was
 * actually sent.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_messages', function (Blueprint $table) {
            $table->id();

            // Public identifier. Tracking pixels and click redirects are handed
            // to recipients, so they must not expose a guessable sequence.
            $table->uuid('uuid')->unique();

            $table->string('dedupe_key')->nullable()->unique();

            // What produced this message. `template_key` is denormalised on
            // purpose: filtering the log by template is the single most common
            // query and must not need a join, and it keeps working after a
            // template row is deleted.
            $table->string('template_key')->nullable();
            $table->string('mailable_class')->nullable();

            // The domain object the message is about (a User, a Form, a
            // Subscription, later an automation run or broadcast). Morph rather
            // than a column per source so later phases add senders without
            // another ALTER on what becomes the largest table in the schema.
            $table->nullableMorphs('source');

            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();

            // Stored lowercased. Suppression and per-recipient history are both
            // matched on this, and neither may be defeated by casing.
            $table->string('to_email');
            $table->string('to_name')->nullable();

            $table->text('subject')->nullable();

            // transactional | lifecycle | marketing | operational
            //
            // Load-bearing, not descriptive: it decides whether an unsubscribe
            // may block the message, whether List-Unsubscribe headers are
            // added, and whether open/click tracking is applied.
            $table->string('category', 32)->default('transactional');

            // queued | sending | sent | delivered | bounced | complained
            // | failed | suppressed | shadow | cancelled
            $table->string('status', 32)->default('queued');

            $table->string('provider', 40)->nullable();
            $table->string('provider_message_id')->nullable();
            $table->string('mailer', 40)->nullable();
            $table->string('locale', 8)->nullable();

            $table->timestamp('queued_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('delivered_at')->nullable();
            $table->timestamp('first_opened_at')->nullable();
            $table->timestamp('first_clicked_at')->nullable();
            // Bounce, complaint and failure are kept apart rather than sharing
            // one "it went wrong" column, because they call for opposite
            // responses: a bounce means stop writing to this address, a
            // complaint means stop mailing this person at all and costs us
            // sender reputation, and a failure is our own send path breaking
            // and is worth retrying.
            $table->timestamp('bounced_at')->nullable();
            $table->timestamp('complained_at')->nullable();
            $table->timestamp('failed_at')->nullable();
            $table->timestamp('suppressed_at')->nullable();

            $table->unsignedInteger('open_count')->default(0);
            $table->unsignedInteger('click_count')->default(0);

            $table->text('error')->nullable();
            $table->string('suppression_reason', 40)->nullable();

            $table->json('metadata')->nullable();

            $table->timestamps();

            // Provider events arrive keyed only by their message id, on a table
            // that grows with total send volume — this lookup is on the hot
            // path of the every-minute SES consumer.
            $table->index('provider_message_id');

            // Every admin list view is "most recent first, filtered by one
            // facet", so each facet is paired with the sort column.
            $table->index(['status', 'created_at']);
            $table->index(['category', 'created_at']);
            $table->index(['template_key', 'created_at']);
            $table->index(['to_email', 'created_at']);
            $table->index(['user_id', 'created_at']);
        });

        Schema::create('email_message_events', function (Blueprint $table) {
            $table->id();

            $table->foreignId('email_message_id')->constrained()->cascadeOnDelete();

            $table->string('event_type', 40);
            $table->timestamp('occurred_at');

            // Provider events are at-least-once. SES will redeliver an SQS
            // message whose handler died after writing, so the same bounce can
            // arrive twice; the unique key is what stops it being counted twice.
            $table->string('dedupe_key')->nullable()->unique();

            $table->string('provider_message_id')->nullable();
            $table->json('metadata')->nullable();

            $table->index(['email_message_id', 'event_type']);
            $table->index(['event_type', 'occurred_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_message_events');
        Schema::dropIfExists('email_messages');
    }
};
