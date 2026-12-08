<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Broadcasts: the one-off sends. Announcements, product updates, the email
 * you write once because something happened.
 *
 * Automations answer "when X happens, mail whoever it happened to". This
 * answers the other half: "mail this set of people, once, now or later".
 *
 * The two share everything below the surface — templates, the consent gate,
 * the ledger, the send window — and differ only in how the recipient list is
 * arrived at. That is why this is three small tables rather than a second
 * engine.
 */
return new class () extends Migration {
    public function up(): void
    {
        // A saved audience. Separate from the broadcast so that "everyone on a
        // paid plan who has never published a form" is written once, reviewed
        // once, and then reused — rather than being retyped, slightly
        // differently, into every campaign that needs it.
        Schema::create('email_segments', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();

            // Stable identifier so a segment can be referenced from seed data,
            // an artisan command or an agent without knowing its row id.
            $table->string('key')->unique();
            $table->string('name');
            $table->text('description')->nullable();

            // Which table the filter runs against. Only `user` today; the
            // column exists so adding workspaces later is data, not a
            // migration.
            $table->string('entity', 32)->default('user');

            // An allow-listed filter tree, never SQL. See EmailAudienceResolver.
            $table->json('filter');

            // Shipped segments are recreated by the importer, so deleting one
            // would be a no-op that looks like a deletion.
            $table->boolean('is_system')->default(false);

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();

            // Resolving an audience is expensive enough that the list screen
            // should not do it per row. Cached, with the time it was taken so
            // nobody mistakes a stale number for a live one.
            $table->unsignedInteger('cached_size')->nullable();
            $table->timestamp('cached_size_at')->nullable();

            $table->timestamps();
        });

        Schema::create('email_broadcasts', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();

            $table->string('name');
            $table->text('description')->nullable();

            // By key, not id: a broadcast that outlives a template rebuild
            // should still say what it sent.
            $table->string('template_key');

            $table->foreignId('email_segment_id')->nullable()->constrained()->nullOnDelete();

            // An ad-hoc audience, for the send that does not deserve a saved
            // segment. Exactly one of this and the segment is set.
            $table->json('audience_filter')->nullable();

            $table->string('status', 32)->default('draft');

            $table->timestamp('scheduled_at')->nullable();

            // The rate limit that keeps a large send from looking like a spam
            // run to the receiving side, and from saturating the queue that
            // password resets share.
            $table->unsignedInteger('throttle_per_minute')->default(60);

            $table->timestamp('audience_locked_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('paused_at')->nullable();

            $table->unsignedInteger('total_recipients')->default(0);
            $table->unsignedInteger('sent_count')->default(0);
            $table->unsignedInteger('failed_count')->default(0);
            $table->unsignedInteger('skipped_count')->default(0);

            // Extra template variables for this send, over the per-recipient
            // context. The announcement's headline, the release notes link.
            $table->json('context')->nullable();

            $table->string('stopped_reason')->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();

            $table->index(['status', 'scheduled_at']);
        });

        // The materialised recipient list.
        //
        // Written once when the send starts and then only updated in place.
        // Resolving the audience live on every tick would mean a user who
        // signs up mid-send gets an announcement about something that
        // happened before they existed, and one who is deleted mid-send takes
        // the whole run down.
        Schema::create('email_broadcast_recipients', function (Blueprint $table) {
            $table->id();
            $table->foreignId('email_broadcast_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();

            $table->string('email');
            $table->string('name')->nullable();

            $table->string('status', 32)->default('pending');

            // Set when a worker takes the row and cleared when it resolves.
            // A crash between the two would otherwise strand the row in
            // `claimed` forever, and the broadcast would report itself
            // finished with those people silently never mailed.
            $table->timestamp('claimed_at')->nullable();

            $table->foreignId('email_message_id')->nullable()->constrained()->nullOnDelete();

            $table->string('skip_reason', 64)->nullable();
            $table->text('error')->nullable();
            $table->timestamp('sent_at')->nullable();

            $table->timestamps();

            // One address, one copy. The uniqueness is the whole defence
            // against a retried materialisation mailing somebody twice.
            $table->unique(['email_broadcast_id', 'email'], 'email_broadcast_recipient_unique');
            $table->index(['email_broadcast_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_broadcast_recipients');
        Schema::dropIfExists('email_broadcasts');
        Schema::dropIfExists('email_segments');
    }
};
