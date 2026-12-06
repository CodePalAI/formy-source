<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->json('past_due_email_context')->nullable();
            $table->string('past_due_notified_transaction_id')->nullable();
            $table->timestamp('last_payment_failure_at', 6)->nullable();
            $table->timestamp('paddle_status_updated_at', 6)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->dropColumn([
                'past_due_email_context',
                'past_due_notified_transaction_id',
                'last_payment_failure_at',
                'paddle_status_updated_at',
            ]);
        });
    }
};
