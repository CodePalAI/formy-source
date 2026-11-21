<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('sheets_metadata_reservations', function (Blueprint $table): void {
            $table->timestamp('cleanup_checked_at')->nullable();
            $table->index(['state', 'cleanup_checked_at', 'id'], 'sheets_receipt_cleanup_scan');
        });
    }

    public function down(): void
    {
        Schema::table('sheets_metadata_reservations', function (Blueprint $table): void {
            $table->dropIndex('sheets_receipt_cleanup_scan');
            $table->dropColumn('cleanup_checked_at');
        });
    }
};
