<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Persistent audit trail for Formy admin/moderator actions performed
     * through the backoffice. Slack/log alerting remains in place; this
     * table is the in-app source of truth so support reviews don't depend
     * on log retention. Each row captures who did what to whom, with a
     * compact summary and free-form metadata for context.
     */
    public function up(): void
    {
        Schema::create('admin_audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('actor_id')->constrained('users')->cascadeOnDelete();
            // Role snapshot at the time of the action (admin|moderator).
            // Admins are automatically moderators via accessor; persist the
            // strongest role so audit reads don't depend on config drift.
            $table->string('actor_role', 16);
            // Dotted action key, e.g. `user.block`, `subscription.cancel`,
            // `form.restore`, `impersonation.start`, `billing.customer.update`.
            $table->string('action', 64);
            // Optional polymorphic target — usually a User, but may be a
            // Subscription, Form, Workspace, or Transaction. `target_id`
            // is a string so Paddle ids (`sub_…`, `txn_…`) work too.
            $table->string('target_type', 64)->nullable();
            $table->string('target_id', 64)->nullable();
            // `success` for completed actions, `failure` for guarded
            // rejections we still want auditable (e.g. blocked admin block).
            $table->string('status', 16)->default('success');
            $table->string('summary', 255)->nullable();
            $table->json('meta')->nullable();
            $table->string('ip', 64)->nullable();
            $table->string('user_agent', 255)->nullable();
            $table->timestamps();

            $table->index('actor_id');
            $table->index('action');
            $table->index(['target_type', 'target_id']);
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_audit_logs');
    }
};
