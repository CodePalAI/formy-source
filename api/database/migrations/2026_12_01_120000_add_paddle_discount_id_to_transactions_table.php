<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The Paddle discount a completed transaction used (`data.discount_id`), as
 * the `transaction.completed` / `transaction.updated` webhooks report it.
 *
 * Cashier keeps no record of it. The partner statement credits an account
 * whose payments used a partner's member discount
 * (App\Service\Partners\PartnerDiscounts), and a subscription's own discount
 * column forgets it once its recurring intervals run out. Filled from now
 * on; no partner discount existed before this column.
 *
 * Not one transaction: the column add gives up after five seconds instead of
 * queueing requests behind a long transaction, and the partial index is built
 * concurrently. Idempotent, so a failed run can be retried.
 */
return new class () extends Migration {
    public $withinTransaction = false;

    private const INDEX = 'transactions_paddle_discount_id_index';

    public function up(): void
    {
        $pgsql = DB::getDriverName() === 'pgsql';

        if (!Schema::hasColumn('transactions', 'paddle_discount_id')) {
            if ($pgsql) {
                DB::statement("SET lock_timeout = '5s'");
            }
            try {
                Schema::table('transactions', function (Blueprint $table) {
                    $table->string('paddle_discount_id')->nullable();
                });
            } finally {
                if ($pgsql) {
                    DB::statement('RESET lock_timeout');
                }
            }
        }

        if ($pgsql) {
            // A concurrent build that failed leaves an invalid index behind.
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS '.self::INDEX);
            DB::statement('CREATE INDEX CONCURRENTLY '.self::INDEX
                .' ON transactions (paddle_discount_id) WHERE paddle_discount_id IS NOT NULL');
        } elseif (!Schema::hasIndex('transactions', self::INDEX)) {
            Schema::table('transactions', function (Blueprint $table) {
                $table->index('paddle_discount_id', self::INDEX);
            });
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS '.self::INDEX);
        } elseif (Schema::hasIndex('transactions', self::INDEX)) {
            Schema::table('transactions', function (Blueprint $table) {
                $table->dropIndex(self::INDEX);
            });
        }

        if (Schema::hasColumn('transactions', 'paddle_discount_id')) {
            Schema::table('transactions', function (Blueprint $table) {
                $table->dropColumn('paddle_discount_id');
            });
        }
    }
};
