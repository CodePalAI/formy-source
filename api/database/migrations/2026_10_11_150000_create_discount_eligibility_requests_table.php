<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A nonprofit's or student's request for the 50% discount, made in the app
 * before paying, with the proof a moderator decides on.
 *
 * The proof file is personal data with a short life: the columns describing
 * it are cleared when the purge deletes it, while the decision (who, when,
 * why) stays for as long as the account does. `proof_sha256` survives the
 * purge so a reviewer can still be told that the same document was sent from
 * another account.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('discount_eligibility_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            // nonprofit | student
            $table->string('type', 16);
            // The nonprofit's registered name, or the student's institution.
            $table->string('organization_name', 191);
            // Nonprofits only: the 9-digit registration number (מספר עמותה).
            $table->string('registration_number', 16)->nullable()->index();
            $table->text('note')->nullable();
            // pending | approved | rejected | withdrawn | expired
            $table->string('status', 16)->default('pending');
            // Shown to the user on a rejection; never an internal remark.
            $table->text('reason')->nullable();
            $table->text('internal_note')->nullable();
            $table->foreignId('decided_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();

            $table->string('proof_path')->nullable();
            $table->string('proof_name')->nullable();
            $table->string('proof_mime', 100)->nullable();
            $table->unsignedInteger('proof_size')->nullable();
            $table->char('proof_sha256', 64)->nullable()->index();
            $table->timestamp('proof_purged_at')->nullable();

            // Where the request was made from and which plan was on screen, so
            // the approval email can lead straight back to that checkout.
            $table->string('plan_family', 16)->nullable();
            $table->string('plan_interval', 16)->nullable();
            $table->string('source_surface', 32)->nullable();

            // Set when the approval put the discount on a subscription the
            // user already had.
            $table->foreignId('applied_subscription_id')->nullable()->constrained('subscriptions')->nullOnDelete();
            $table->timestamp('discount_applied_at')->nullable();

            $table->timestamps();

            $table->index(['status', 'created_at']);
            $table->index(['user_id', 'created_at']);
        });

        // DiscountEligibility checks under a user lock; this makes a second
        // open request impossible even if that check is ever bypassed.
        // Partial indexes exist on PostgreSQL and SQLite; MySQL deployments are
        // self-hosted with pricing off and never take a request.
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement("CREATE UNIQUE INDEX discount_eligibility_requests_one_pending_per_user ON discount_eligibility_requests (user_id) WHERE status = 'pending'");
        }
    }

    public function down(): void
    {
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('DROP INDEX IF EXISTS discount_eligibility_requests_one_pending_per_user');
        }

        Schema::dropIfExists('discount_eligibility_requests');
    }
};
