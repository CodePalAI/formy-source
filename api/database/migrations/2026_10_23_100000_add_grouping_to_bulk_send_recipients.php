<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One bulk-send row per document, not per address.
 *
 * A grouped batch turns several sheet rows ("the owners of apartment 4") into
 * one document signed in turn by each of them, so two documents in one batch
 * may now start with the same address: one owner of two apartments, or two
 * apartments whose first owner shares a mailbox. `unique(bulk_send_id, email)`
 * would refuse the second, so the uniqueness moves to `dedupe_key`:
 * the address itself for an ungrouped row (exactly what the old index
 * enforced) and `g:<group>` for a grouped document.
 *
 * Rollout: the previously deployed code inserts rows without `dedupe_key`.
 * NULLs never collide in a unique index, and that code de-duplicates addresses
 * itself before inserting, so it keeps working until the new code replaces it.
 * Existing rows get their address as the key, which the old index already
 * proved unique per batch.
 *
 * The other direction matters more. Code that predates grouping knows a row
 * only by `email`, so if it sent a grouped document it would address every
 * signer slot to the first signer. That code can still run while old and new
 * tasks overlap in a deploy, or after a rollback. A grouped batch therefore
 * keeps its pinned form revision in `grouped_form_revision` and leaves
 * `form_revision` NULL. Older code refuses any batch without a revision
 * (428 before anything is claimed or sent, and the scheduler parks it as
 * failed) rather than guess, so it can refuse a grouped batch but never
 * misaddress one. The new code reads either column through
 * `BulkSend::admittedFormRevision()`.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->string('group_key', 191)->nullable()->after('phone');
            $table->json('signers')->nullable()->after('group_key');
            $table->json('source_rows')->nullable()->after('signers');
            $table->string('dedupe_key', 300)->nullable()->after('source_rows');
            $table->string('error_code', 40)->nullable()->after('error');
        });

        DB::table('bulk_send_recipients')
            ->select('id')
            ->whereNull('dedupe_key')
            ->orderBy('id')
            ->chunkById(1000, function ($rows): void {
                DB::table('bulk_send_recipients')
                    ->whereIn('id', $rows->pluck('id')->all())
                    // The stored address exactly, never re-normalised: the
                    // old unique index proved it unique per batch, and the
                    // send always stored addresses already lower-cased.
                    ->update(['dedupe_key' => DB::raw('email')]);
            });

        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->unique(['bulk_send_id', 'dedupe_key']);
            $table->dropUnique(['bulk_send_id', 'email']);
            $table->index(['bulk_send_id', 'email']);
        });

        Schema::table('bulk_sends', function (Blueprint $table) {
            $table->string('group_by_label', 100)->nullable()->after('delivery_channel');
            $table->unsignedBigInteger('grouped_form_revision')->nullable()->after('group_by_label');
        });
    }

    public function down(): void
    {
        $collides = DB::table('bulk_send_recipients')
            ->select('bulk_send_id', 'email')
            ->groupBy('bulk_send_id', 'email')
            ->havingRaw('count(*) > 1')
            ->exists();

        if ($collides) {
            // Restoring one-row-per-address would have to delete documents
            // that were really sent. That is a decision for a person.
            throw new \RuntimeException(
                'bulk_send_recipients holds grouped batches that share an address; '
                .'resolve them before rolling back.'
            );
        }

        Schema::table('bulk_sends', function (Blueprint $table) {
            $table->dropColumn(['group_by_label', 'grouped_form_revision']);
        });

        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->dropIndex(['bulk_send_id', 'email']);
            $table->unique(['bulk_send_id', 'email']);
            $table->dropUnique(['bulk_send_id', 'dedupe_key']);
        });

        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->dropColumn(['group_key', 'signers', 'source_rows', 'dedupe_key', 'error_code']);
        });
    }
};
