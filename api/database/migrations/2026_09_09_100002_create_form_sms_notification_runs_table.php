<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_sms_notification_runs', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_integration_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_submission_id')->constrained()->cascadeOnDelete();
            $table->foreignId('event_id')->nullable()->constrained('form_integrations_events')->nullOnDelete();
            $table->string('status', 20)->default('unknown');
            $table->json('data')->nullable();
            $table->timestamps();
            $table->unique(['form_integration_id', 'form_submission_id'], 'form_sms_run_identity');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_sms_notification_runs');
    }
};
