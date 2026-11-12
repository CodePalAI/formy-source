<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Set when an OAuth sign-in claims an unverified account that still has
 * someone else's access in it (workspace members, form integrations, Zapier
 * hooks, payment, invoicing or CashCow connections). The dashboard asks the
 * owner to review them until they answer "הכול מוכר לי", which clears it.
 *
 * A nullable column with no default, so Postgres adds it without rewriting
 * the table.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->timestamp('claim_review_pending_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('claim_review_pending_at'));
    }
};
