<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('admin_alert_deliveries', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->char('intent_hash', 64)->unique();
            $table->foreignId('alert_id')->nullable()->constrained('admin_alerts')->nullOnDelete();
            $table->string('state', 16)->default('pending');
            $table->string('failure_code', 32)->nullable();
            $table->unsignedSmallInteger('dispatches')->default(0);
            $table->timestampTz('last_dispatched_at')->nullable();
            $table->timestampTz('attempted_at')->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('expires_at');
            $table->timestampTz('retain_until');
            $table->timestampTz('erased_at')->nullable();
            $table->timestampsTz();
            $table->index(['state', 'attempted_at']);
            $table->index(['state', 'last_dispatched_at']);
            $table->index(['erased_at', 'retain_until']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_alert_deliveries');
    }
};
