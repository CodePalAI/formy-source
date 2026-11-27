<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        $this->upgradeSubscriptionsTable();
        $this->upgradeSubscriptionItemsTable();
    }

    public function down(): void
    {
        // Forward-only compatibility migration: keep Paddle columns once added.
    }

    private function upgradeSubscriptionsTable(): void
    {
        if (!Schema::hasTable('subscriptions')) {
            return;
        }

        Schema::table('subscriptions', function (Blueprint $table) {
            if (!Schema::hasColumn('subscriptions', 'billable_type')) {
                $table->string('billable_type')->nullable()->after('id');
            }

            if (!Schema::hasColumn('subscriptions', 'billable_id')) {
                $table->unsignedBigInteger('billable_id')->nullable()->after('billable_type');
            }

            if (!Schema::hasColumn('subscriptions', 'paddle_id')) {
                $table->string('paddle_id')->nullable()->after('type');
            }

            if (!Schema::hasColumn('subscriptions', 'status')) {
                $table->string('status')->nullable()->after('paddle_id');
            }

            if (!Schema::hasColumn('subscriptions', 'paused_at')) {
                $table->timestamp('paused_at')->nullable()->after('trial_ends_at');
            }
        });

        if (Schema::hasColumn('subscriptions', 'user_id')) {
            DB::table('subscriptions')
                ->whereNull('billable_type')
                ->update(['billable_type' => 'App\\Models\\User']);

            DB::table('subscriptions')
                ->whereNull('billable_id')
                ->update(['billable_id' => DB::raw('user_id')]);
        }

        if (Schema::hasColumn('subscriptions', 'stripe_id')) {
            DB::table('subscriptions')
                ->whereNull('paddle_id')
                ->update(['paddle_id' => DB::raw('stripe_id')]);
        }

        if (Schema::hasColumn('subscriptions', 'stripe_status')) {
            DB::table('subscriptions')
                ->whereNull('status')
                ->update(['status' => DB::raw('stripe_status')]);
        }
    }

    private function upgradeSubscriptionItemsTable(): void
    {
        if (!Schema::hasTable('subscription_items')) {
            return;
        }

        Schema::table('subscription_items', function (Blueprint $table) {
            if (!Schema::hasColumn('subscription_items', 'product_id')) {
                $table->string('product_id')->nullable()->after('subscription_id');
            }

            if (!Schema::hasColumn('subscription_items', 'price_id')) {
                $table->string('price_id')->nullable()->after('product_id');
            }

            if (!Schema::hasColumn('subscription_items', 'status')) {
                $table->string('status')->nullable()->after('price_id');
            }
        });

        if (Schema::hasColumn('subscription_items', 'stripe_product')) {
            DB::table('subscription_items')
                ->whereNull('product_id')
                ->update(['product_id' => DB::raw('stripe_product')]);
        }

        if (Schema::hasColumn('subscription_items', 'stripe_price')) {
            DB::table('subscription_items')
                ->whereNull('price_id')
                ->update(['price_id' => DB::raw('stripe_price')]);
        }

        DB::table('subscription_items')
            ->whereNull('status')
            ->update(['status' => 'active']);
    }
};
