<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('morning_connections', function (Blueprint $table) {
            $table->string('morning_business_id', 128)->nullable()->after('morning_user_id');
            $table->index(['environment', 'morning_business_id'], 'morning_connections_partner_business');
        });

        Schema::table('morning_partner_connection_attempts', function (Blueprint $table) {
            $table->timestamp('callback_overdue_at')->nullable()->after('last_callback_at');
            $table->index(['environment', 'status', 'request_sent_at', 'callback_overdue_at'], 'morning_partner_attempts_overdue');
        });
    }

    public function down(): void
    {
        Schema::table('morning_partner_connection_attempts', function (Blueprint $table) {
            $table->dropIndex('morning_partner_attempts_overdue');
            $table->dropColumn('callback_overdue_at');
        });

        Schema::table('morning_connections', function (Blueprint $table) {
            $table->dropIndex('morning_connections_partner_business');
            $table->dropColumn('morning_business_id');
        });
    }
};
