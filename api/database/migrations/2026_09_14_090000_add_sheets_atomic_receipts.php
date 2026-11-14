<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('sheets_submission_deliveries', function (Blueprint $table) {
            $table->unsignedSmallInteger('protocol_version')->default(1);
            $table->unsignedInteger('layout_generation')->default(1);
            $table->string('destination_spreadsheet_id')->nullable();
            $table->unsignedInteger('destination_sheet_id')->nullable();
            $table->unsignedBigInteger('receipt_id')->nullable()->index();
        });

        Schema::create('sheets_metadata_reservations', function (Blueprint $table) {
            $table->id();
            $table->string('spreadsheet_id');
            $table->unsignedInteger('sheet_id');
            $table->unsignedInteger('metadata_id');
            $table->string('metadata_key', 32);
            $table->string('metadata_value', 160);
            $table->string('kind', 16);
            $table->unsignedSmallInteger('protocol_version')->default(2);
            $table->unsignedInteger('layout_generation');
            $table->foreignId('form_integration_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('delivery_id')->nullable()->index();
            $table->string('state', 16)->default('reserved');
            $table->string('sender_token', 64)->nullable();
            $table->string('request_hash', 64)->nullable();
            $table->json('projection')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('confirmed_at')->nullable();
            $table->timestamp('cleaned_at')->nullable();
            $table->timestamps();
            // Never recycle an ID, including after remote marker cleanup.
            $table->unique(['spreadsheet_id', 'metadata_id'], 'sheets_metadata_id_unique');
            $table->index(['form_integration_id', 'kind', 'state'], 'sheets_marker_cleanup');
        });

        Schema::create('sheets_column_migrations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_integration_id')->unique()->constrained()->cascadeOnDelete();
            $table->unsignedInteger('generation');
            $table->string('state', 24)->default('preflight');
            $table->string('error_code')->nullable();
            $table->json('plan')->nullable();
            $table->unsignedBigInteger('receipt_id')->nullable();
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('confirmed_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        // Rolling application code back must retain these evidence tables.
        if (\Illuminate\Support\Facades\DB::table('form_integrations')
            ->where('integration_id', 'google_sheets_v2')->exists()) {
            throw new RuntimeException('Converted Sheets connections require the v2 reader. Do not drop their delivery evidence.');
        }

        Schema::dropIfExists('sheets_column_migrations');
        Schema::dropIfExists('sheets_metadata_reservations');
        Schema::table('sheets_submission_deliveries', function (Blueprint $table) {
            $table->dropColumn([
                'protocol_version', 'layout_generation', 'destination_spreadsheet_id',
                'destination_sheet_id', 'receipt_id',
            ]);
        });
    }
};
