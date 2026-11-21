<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schema;

/**
 * Per-account feature flag assignments.
 *
 * One row per (user, flag). The row is kept even when a flag is switched back
 * off — `enabled` is a column rather than the row's existence — because the
 * question operators ask after an incident is "who had this and when was it
 * taken away", and a deleted row cannot answer it. `granted_by` and `note`
 * carry the same intent: the admin audit log records the action, this records
 * the current state and why.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('user_feature_flags', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('flag', 64);
            $table->boolean('enabled')->default(false);
            // Why this customer got it. Free text on purpose: the useful
            // answer is usually a deal or a ticket reference.
            $table->string('note', 255)->nullable();
            // The moderator who last changed it. Nulled rather than cascaded
            // so an offboarded employee does not take the grant with them.
            $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            // One state per flag per user; the write path relies on this to
            // upsert rather than accumulate duplicates that would disagree.
            $table->unique(['user_id', 'flag']);
            // "Is this flag live for anyone?" is asked on the integration
            // registry path, so it must be an index lookup, not a scan.
            $table->index(['flag', 'enabled']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_feature_flags');

        // The "which flags are live" answer outlives the request in the shared
        // cache. Left behind, it would keep naming flags whose table no longer
        // exists, and the integration registry would go on believing an
        // override is in force until the entry expired.
        Cache::forget('feature_flags:active_holders');
    }
};
