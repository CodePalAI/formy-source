<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Widen the admin audit trail into a platform-wide event log.
     *
     * The table already answered "what did a moderator do". The questions it
     * now has to answer — "what did this visitor look at before they signed
     * up", "who edited this form and when", "did anyone reach checkout" — are
     * the same shape: an actor, an action, a subject, an instant. Splitting
     * them across two tables would mean every one of those investigations
     * started by guessing which log to open, and the interesting ones cross
     * the boundary (a guest reads a pricing page, registers, creates a form)
     * precisely because that is what a session looks like.
     *
     * So this stays one table, and the new columns are the ones a single log
     * needs to stay usable at that width: a `category` to keep the volume of
     * page views from burying the handful of admin rows, a `session_id` to
     * stitch a visitor's steps together across an anonymous-then-registered
     * boundary, and enough request context to answer "from where" without a
     * second lookup.
     */
    public function up(): void
    {
        Schema::table('admin_audit_logs', function (Blueprint $table) {
            // Coarse bucket, indexed with `created_at` because every read of
            // this table is "recent rows of some kind" — a page view must
            // never make an admin-trail query scan.
            $table->string('category', 24)->default('admin')->after('id');

            // Guests have no actor row, and a deleted user must not take their
            // history with them, so identity is *also* snapshotted inline. The
            // FK is relaxed to null-on-delete below for the same reason.
            $table->string('actor_type', 16)->default('admin')->after('actor_role');
            $table->string('actor_name', 120)->nullable()->after('actor_type');
            $table->string('actor_email', 191)->nullable()->after('actor_name');

            // Who was really at the keyboard. An action taken while
            // impersonating is attributed to the impersonated user everywhere
            // else in the app; here it must not be.
            $table->unsignedBigInteger('impersonator_id')->nullable()->after('actor_email');

            $table->unsignedBigInteger('workspace_id')->nullable()->after('target_id');

            // Where it happened. `url` is the page (or endpoint) and is the
            // single most requested field on this screen; `route` is its named
            // pattern, which is what a filter can group by.
            $table->text('url')->nullable()->after('summary');
            $table->string('route', 160)->nullable()->after('url');
            $table->string('method', 10)->nullable()->after('route');
            $table->text('referrer')->nullable()->after('method');

            // Lifted out of the URL rather than left inside it: "what are
            // people searching for" is a question the log should answer with an
            // index, not with a LIKE over a text column.
            $table->string('search_query', 255)->nullable()->after('referrer');

            // Stable per-browser id, set by the client beacon. This is what
            // turns a list of rows into a visitor journey.
            $table->string('session_id', 64)->nullable()->after('search_query');

            $table->string('country', 2)->nullable()->after('ip');
            $table->string('device', 16)->nullable()->after('country');
            $table->string('browser', 40)->nullable()->after('device');
            $table->string('platform', 40)->nullable()->after('browser');

            // How long the client spent on the page, in milliseconds. Only
            // navigation rows carry it.
            $table->unsignedInteger('duration_ms')->nullable()->after('platform');

            $table->index(['category', 'created_at']);
            $table->index(['action', 'created_at']);
            $table->index(['session_id', 'created_at']);
            $table->index('workspace_id');
            $table->index('actor_type');
        });

        // `action` outgrew 64 characters once client events joined
        // (`navigation.page_view`, `integration.zapier.created`), and the user
        // agent never fit in 255 to begin with — it was silently truncated
        // mid-token, which is worse than useless for identifying a client.
        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->string('action', 96)->change();
            $table->text('user_agent')->nullable()->change();
            $table->string('actor_role', 24)->nullable()->change();
        });

        // Existing rows predate every column above. They are all admin actions
        // by construction — that is all this table held — so labelling them
        // anything else would misreport history.
        DB::table('admin_audit_logs')->update([
            'category' => 'admin',
            'actor_type' => 'admin',
        ]);

        $this->relaxActorForeignKey();
    }

    public function down(): void
    {
        // Reverse of `relaxActorForeignKey`. It has to run before the columns
        // go, because restoring `NOT NULL` means dealing with the guest rows
        // this migration made possible — and their identity only survives in
        // `actor_name`/`actor_email`, which are about to be dropped.
        $this->restoreActorForeignKey();

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->dropIndex(['category', 'created_at']);
            $table->dropIndex(['action', 'created_at']);
            $table->dropIndex(['session_id', 'created_at']);
            $table->dropIndex(['workspace_id']);
            $table->dropIndex(['actor_type']);

            $table->dropColumn([
                'category',
                'actor_type',
                'actor_name',
                'actor_email',
                'impersonator_id',
                'workspace_id',
                'url',
                'route',
                'method',
                'referrer',
                'search_query',
                'session_id',
                'country',
                'device',
                'browser',
                'platform',
                'duration_ms',
            ]);
        });

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->string('action', 64)->change();
            $table->string('user_agent', 255)->nullable()->change();
            $table->string('actor_role', 24)->change();
        });
    }

    /**
     * Restore the original `NOT NULL` + `ON DELETE CASCADE` shape.
     *
     * The rows this migration made possible — guests, failed logins, billing
     * webhooks, and anyone whose account was deleted afterwards — have no
     * `actor_id` and cannot be represented once the column is mandatory again.
     * After this feature has been running they are the *majority* of the table,
     * and they are the security-relevant majority.
     *
     * So this refuses rather than deletes. `migrate:rollback` is something
     * people run reflexively to back out a bad deploy, and a rollback that
     * silently destroys the evidence an audit log exists to preserve inverts
     * the purpose of the table. Discarding them has to be a decision somebody
     * makes on purpose, which is what the environment flag is for.
     */
    private function restoreActorForeignKey(): void
    {
        $orphans = DB::table('admin_audit_logs')->whereNull('actor_id')->count();

        if ($orphans > 0) {
            if (!filter_var(env('AUDIT_ROLLBACK_DISCARD_GUEST_ROWS', false), FILTER_VALIDATE_BOOLEAN)) {
                throw new RuntimeException(
                    "Refusing to roll back: {$orphans} audit rows have no actor (guest activity, failed "
                    . 'logins, billing events, and actions by since-deleted accounts). Restoring the NOT NULL '
                    . 'constraint would delete them permanently. Export them first, then re-run as: '
                    . 'AUDIT_ROLLBACK_DISCARD_GUEST_ROWS=true php artisan migrate:rollback. Set it inline '
                    . 'rather than in .env — a cached config skips .env entirely, and the rollback would '
                    . 'keep refusing with no indication why.'
                );
            }

            DB::table('admin_audit_logs')->whereNull('actor_id')->delete();
        }

        if (Schema::getConnection()->getDriverName() === 'sqlite') {
            Schema::table('admin_audit_logs', function (Blueprint $table) {
                $table->unsignedBigInteger('actor_id')->nullable(false)->change();
            });

            return;
        }

        $this->dropActorForeignKeyIfPresent();

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->unsignedBigInteger('actor_id')->nullable(false)->change();
        });

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->foreign('actor_id')->references('id')->on('users')->cascadeOnDelete();
        });
    }

    /**
     * `actor_id` was `NOT NULL` with `ON DELETE CASCADE`: deleting a user
     * erased every audit row about what they did. For a trail whose whole
     * purpose is surviving the account it describes, that is backwards — and
     * it also barred the guest rows this migration exists to allow. The
     * column becomes nullable and the FK nulls out instead, with the actor's
     * name and email already snapshotted on the row so the history stays
     * readable afterwards.
     *
     * SQLite (the test connection) cannot drop a foreign key in place and
     * Laravel's `dropForeign` is a no-op there; its FKs are also not enforced
     * by default in tests, so nulling the column is sufficient.
     */
    private function relaxActorForeignKey(): void
    {
        $driver = Schema::getConnection()->getDriverName();

        if ($driver === 'sqlite') {
            Schema::table('admin_audit_logs', function (Blueprint $table) {
                $table->unsignedBigInteger('actor_id')->nullable()->change();
            });

            return;
        }

        $this->dropActorForeignKeyIfPresent();

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->unsignedBigInteger('actor_id')->nullable()->change();
        });

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->foreign('actor_id')->references('id')->on('users')->nullOnDelete();
        });
    }

    /**
     * `dropForeign` throws when the constraint is not there, which turns an
     * already-correct database into a failed migration. The state we want is
     * "no FK on actor_id" — reaching it from a database that already has none
     * is success, not an error.
     */
    private function dropActorForeignKeyIfPresent(): void
    {
        $present = collect(Schema::getForeignKeys('admin_audit_logs'))
            ->contains(fn (array $key) => in_array('actor_id', $key['columns'] ?? [], true));

        if (! $present) {
            return;
        }

        Schema::table('admin_audit_logs', function (Blueprint $table) {
            $table->dropForeign(['actor_id']);
        });
    }
};
