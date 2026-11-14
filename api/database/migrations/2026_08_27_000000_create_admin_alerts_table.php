<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Moderation work queue for the backoffice.
     *
     * Automated abuse detection used to act on its own: a positive verdict from
     * the spam prompt blocked the account outright, drafted every form the user
     * owned, and mailed them a suspension notice — with no human in the loop and
     * no in-app record beyond a Slack line. False positives were therefore
     * invisible until the customer complained.
     *
     * Detection now writes a row here instead. The row is the proposed action
     * ("block this user, for this reason"), not the action itself, and it stays
     * on the queue until an operator acknowledges it. `acknowledged_at` is the
     * only mutable column: alerts are never edited or deleted from the UI, so
     * the table doubles as the history of what the detector thought.
     */
    public function up(): void
    {
        Schema::create('admin_alerts', function (Blueprint $table) {
            $table->id();
            // Dotted detector key, e.g. `spam.form`, `spam.email_integration`.
            $table->string('type', 64);
            // `critical` is "the detector would have blocked this account";
            // `warning` is "a human should look". Drives ordering and styling,
            // never behaviour.
            $table->string('severity', 16)->default('warning');
            // The account the alert is about. Nullable so an alert can outlive
            // a deleted account without taking the row with it.
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            // Snapshot of the subject's identity, because the point of reading
            // this table is often that the account is already gone.
            $table->string('user_name')->nullable();
            $table->string('user_email')->nullable();
            // Optional polymorphic subject (Form, FormIntegration, …).
            // `target_id` is a string so non-integer ids stay representable.
            $table->string('target_type', 64)->nullable();
            $table->string('target_id', 64)->nullable();
            $table->string('title', 255);
            // The detector's own words — the reason that would have been used
            // for the automatic block, kept verbatim for the operator to judge.
            $table->text('reason')->nullable();
            $table->json('meta')->nullable();
            $table->timestamp('acknowledged_at')->nullable();
            $table->foreignId('acknowledged_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index('type');
            $table->index('severity');
            $table->index('user_id');
            // The tab badge asks "how many are open" on every poll, and the
            // list defaults to open-first — both are served by this index.
            $table->index(['acknowledged_at', 'created_at']);
            $table->index('created_at');
            $table->index(['target_type', 'target_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_alerts');
    }
};
