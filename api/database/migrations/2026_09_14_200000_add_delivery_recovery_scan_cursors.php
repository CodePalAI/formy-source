<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    private const TABLES = [
        'sheets_submission_deliveries' => 'sheets_delivery_recovery_scan',
        'drive_submission_deliveries' => 'drive_delivery_recovery_scan',
    ];

    public function up(): void
    {
        foreach (self::TABLES as $name => $index) {
            Schema::table($name, function (Blueprint $table) use ($index): void {
                $table->timestamp('recovery_checked_at')->nullable();
                $table->index(['state', 'recovery_checked_at', 'id'], $index);
            });
        }
    }

    public function down(): void
    {
        foreach (self::TABLES as $name => $index) {
            Schema::table($name, function (Blueprint $table) use ($index): void {
                $table->dropIndex($index);
                $table->dropColumn('recovery_checked_at');
            });
        }
    }
};
