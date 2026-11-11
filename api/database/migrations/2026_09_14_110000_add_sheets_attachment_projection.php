<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('sheets_submission_deliveries', function (Blueprint $table): void {
            $table->json('attachment_projection')->nullable();
            $table->timestamp('attachment_projection_prepared_at')->nullable();
        });
    }

    public function down(): void
    {
        if (\Illuminate\Support\Facades\DB::table('form_integrations')->where('integration_id', 'google_sheets_v2')->exists()) {
            throw new RuntimeException('Versioned Sheets connections must be retired before removing their projection evidence.');
        }
        Schema::table('sheets_submission_deliveries', function (Blueprint $table): void {
            $table->dropColumn(['attachment_projection', 'attachment_projection_prepared_at']);
        });
    }
};
