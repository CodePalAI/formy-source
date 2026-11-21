<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('email_broadcasts', function (Blueprint $table) {
            // Null deliberately preserves the distinction between legacy sends
            // and content that an administrator actually reviewed.
            $table->json('dispatch_snapshot')->nullable();
            $table->unsignedInteger('uncertain_count')->default(0);
        });
    }

    public function down(): void
    {
        Schema::table('email_broadcasts', function (Blueprint $table) {
            $table->dropColumn(['dispatch_snapshot', 'uncertain_count']);
        });
    }
};
