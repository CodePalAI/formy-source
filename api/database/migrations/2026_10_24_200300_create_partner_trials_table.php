<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The Fireberry trial: 14 days of Basic, started by the first real send.
 *
 * It runs through `pro_grant_offers` like the signature-form trial, so it
 * shares that lifecycle (reminders, the end, the downgrade), under its own
 * source. The ledger below is what makes "one trial per Fireberry
 * organization" hold across reinstalls, and per account on top of that,
 * because a Fireberry organization id is a claim nobody can verify.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('partner_trials', function (Blueprint $table) {
            $table->id();
            $table->string('partner', 20);
            $table->string('external_org_id', 64);
            $table->foreignId('partner_connection_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('email_hash', 64)->nullable();
            $table->foreignId('pro_grant_offer_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('started_at');
            $table->timestamp('ends_at');
            $table->unsignedSmallInteger('sms_allowance')->default(0);
            $table->unsignedSmallInteger('sms_used')->default(0);
            $table->timestamp('recap_10_sent_at')->nullable();
            $table->timestamp('recap_13_sent_at')->nullable();
            $table->timestamps();

            $table->unique(['partner', 'external_org_id']);
            $table->index(['partner', 'user_id']);
            $table->index(['partner', 'email_hash']);
        });

        // A plain column first: on SQLite, adding a foreign key rebuilds the
        // table, and the rebuild would recreate the signature trial's partial
        // index (2026_09_28_000100) without its WHERE clause. Postgres gets
        // the constraint as well.
        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->unsignedBigInteger('partner_connection_id')->nullable()->after('source');
            $table->index('partner_connection_id');
        });

        if (DB::getDriverName() === 'pgsql') {
            Schema::table('pro_grant_offers', function (Blueprint $table) {
                $table->foreign('partner_connection_id')->references('id')->on('partner_connections')->nullOnDelete();
            });
        }

        // One Fireberry trial per account, however many organizations it
        // connects, enforced below the service's own check as the signature
        // trial is (2026_09_28_000100).
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement("CREATE UNIQUE INDEX pro_grant_offers_one_partner_trial_per_user ON pro_grant_offers (user_id) WHERE source = 'partner_trial'");
        }

        // Test completions before the trial (QR, sends to yourself) are free
        // and capped per connection; counted here, not in the signed meter.
        Schema::table('partner_connections', function (Blueprint $table) {
            $table->unsignedSmallInteger('test_completions')->default(0)->after('paid_at');
        });
    }

    public function down(): void
    {
        Schema::table('partner_connections', function (Blueprint $table) {
            $table->dropColumn('test_completions');
        });

        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('DROP INDEX IF EXISTS pro_grant_offers_one_partner_trial_per_user');
        }

        if (DB::getDriverName() === 'pgsql') {
            Schema::table('pro_grant_offers', function (Blueprint $table) {
                $table->dropForeign(['partner_connection_id']);
            });
        }

        Schema::table('pro_grant_offers', function (Blueprint $table) {
            $table->dropIndex(['partner_connection_id']);
            $table->dropColumn('partner_connection_id');
        });

        Schema::dropIfExists('partner_trials');
    }
};
