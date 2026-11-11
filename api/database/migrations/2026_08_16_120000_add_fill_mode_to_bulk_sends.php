<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Bulk send learns the other half of what "send this to everyone" means.
 *
 * Until now a batch could only ever be *sign*: one prepared document, already
 * complete, delivered to people whose only possible action is to sign it. That
 * covers a standard agreement going out to a customer list, and nothing else.
 *
 * The commoner case locally is the opposite — health declarations, parent
 * consents, employee details, onboarding packs — where every person supplies
 * *their own* answers and the batch exists to collect them. That is `fill`:
 * no submission is created up front, each recipient gets a personal link to
 * the ordinary public form, and the row here is what turns "we sent 200
 * links" into "163 came back".
 *
 * The token is stored hashed for the same reason a signing participant's is:
 * the raw value exists once, in the outbound email, so a database dump yields
 * no usable links and nulling the hash revokes one immediately.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bulk_sends', function (Blueprint $table) {
            // sign | fill
            //
            // Defaulted to `sign` so every batch that already exists keeps
            // meaning exactly what it meant when it was sent.
            $table->string('mode', 12)->default('sign')->after('name');
        });

        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->string('invite_token_hash', 64)->nullable()->after('form_submission_id');

            // Opened and completed are tracked apart on purpose. "Nobody has
            // filled it in" and "nobody has even opened it" call for opposite
            // responses from the sender, and collapsing them into one status
            // hides which one is happening.
            $table->timestamp('opened_at')->nullable()->after('sent_at');
            $table->timestamp('completed_at')->nullable()->after('opened_at');

            $table->timestamp('last_reminded_at')->nullable()->after('completed_at');
            $table->unsignedSmallInteger('reminder_count')->default(0)->after('last_reminded_at');

            // Lookup key for the public invite endpoint, which has nothing but
            // the token to go on.
            $table->index('invite_token_hash');
        });
    }

    public function down(): void
    {
        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->dropIndex(['invite_token_hash']);
            $table->dropColumn([
                'invite_token_hash',
                'opened_at',
                'completed_at',
                'last_reminded_at',
                'reminder_count',
            ]);
        });

        Schema::table('bulk_sends', function (Blueprint $table) {
            $table->dropColumn('mode');
        });
    }
};
