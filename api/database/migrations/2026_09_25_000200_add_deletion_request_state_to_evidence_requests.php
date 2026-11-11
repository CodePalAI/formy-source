<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('evidence_requests', function (Blueprint $table) {
            $table->timestamp('deletion_requested_at')->nullable()->after('access_revoked_at')->index();
            $table->string('deletion_reason_code', 64)->nullable()->after('deletion_requested_at');
            $table->json('deletion_requested_by')->nullable()->after('deletion_reason_code');
        });
    }

    public function down(): void
    {
        Schema::table('evidence_requests', function (Blueprint $table) {
            $table->dropIndex(['deletion_requested_at']);
            $table->dropColumn(['deletion_requested_at', 'deletion_reason_code', 'deletion_requested_by']);
        });
    }
};
