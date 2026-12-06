<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Consent: the two tables that decide whether an email is allowed to leave.
 *
 * `email_suppressions` is keyed by address rather than by user because the
 * addresses that most need suppressing are the ones with no account — a typo'd
 * recipient that hard-bounces, an address that complained and then deleted its
 * account, an address on a form notification. Keying on `user_id` would leave
 * exactly those cases unblockable.
 *
 * `email_preferences` is the opposite: a signed-in person turning off one kind
 * of mail while keeping the rest. It is keyed by user because that is a
 * decision about an account, and it survives an address change.
 *
 * They are separate tables rather than one because they answer at different
 * strengths. A suppression is a hard stop that the product may not override; a
 * preference is a choice within the mail the product still considers optional.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_suppressions', function (Blueprint $table) {
            $table->id();

            // Stored lowercased and trimmed by the model. Address comparison is
            // case-insensitive in every mail system that matters, and a
            // suppression that misses because someone typed a capital letter is
            // worse than no suppression at all — it reads as working.
            $table->string('email');

            // `all` blocks everything including transactional, and is reserved
            // for addresses that are *broken* rather than unwilling — a hard
            // bounce means nothing will ever arrive. `optional` is the
            // unsubscribe scope: it blocks lifecycle and marketing while
            // leaving password resets and billing notices alone, because a
            // person who does not want product tips still needs to get back
            // into their account.
            $table->string('scope')->default('optional');

            $table->string('reason');
            $table->string('source')->nullable();

            // Set only for suppressions that are meant to lift on their own,
            // such as a mailbox that was full. Null means permanent.
            $table->timestamp('expires_at')->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('email_message_id')->nullable()->constrained('email_messages')->nullOnDelete();
            $table->text('note')->nullable();
            $table->timestamps();

            // One row per address per scope. Re-suppressing an already
            // suppressed address is a no-op rather than a duplicate, which
            // matters because SES re-delivers notifications.
            $table->unique(['email', 'scope']);

            // The gate's only query: every scope for one address.
            $table->index(['email', 'expires_at']);
            $table->index('reason');
            $table->index('created_at');
        });

        Schema::create('email_preferences', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();

            // A category today; a narrower topic later. Kept as a free string
            // so adding "weekly digest" does not need a migration.
            $table->string('topic');

            $table->boolean('subscribed')->default(true);
            $table->string('source')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'topic']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_preferences');
        Schema::dropIfExists('email_suppressions');
    }
};
