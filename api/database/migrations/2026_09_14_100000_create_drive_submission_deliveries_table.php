<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('drive_submission_deliveries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_submission_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_integration_id')->constrained()->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('oauth_id')->nullable();
            $table->string('account_hash', 64)->nullable();
            $table->string('source_hash', 64);
            $table->unsignedSmallInteger('payload_version')->default(1);
            $table->json('payload')->nullable();
            $table->json('settings');
            $table->json('manifest');
            $table->json('destination')->nullable();
            $table->string('state')->default('pending');
            $table->unsignedInteger('attempts')->default(0);
            $table->unsignedInteger('retry_count')->default(0);
            $table->string('claim_token', 64)->nullable();
            $table->timestamp('lease_expires_at')->nullable();
            $table->timestamp('next_attempt_at')->nullable();
            $table->string('error_code')->nullable();
            $table->text('error_message')->nullable();
            $table->timestamp('delivered_at')->nullable();
            $table->timestamp('payload_cleared_at')->nullable();
            $table->string('event_fingerprint', 64)->nullable();
            $table->timestamps();

            $table->unique(
                ['form_integration_id', 'form_submission_id', 'source_hash'],
                'drive_delivery_snapshot_unique',
            );
            $table->index(['state', 'next_attempt_at']);
            $table->index(['state', 'lease_expires_at']);
        });

        Schema::create('drive_submission_files', function (Blueprint $table) {
            $table->id();
            $table->foreignId('drive_submission_delivery_id')
                ->constrained('drive_submission_deliveries')->cascadeOnDelete();
            $table->string('file_key', 64);
            $table->unsignedInteger('position');
            $table->string('storage_disk');
            $table->text('storage_path');
            $table->text('name');
            $table->string('identity_marker', 64);
            $table->string('mime_type')->nullable();
            $table->string('content_md5', 32)->nullable();
            $table->unsignedBigInteger('size')->nullable();
            $table->string('google_file_id')->nullable();
            $table->string('folder_id')->nullable();
            $table->text('file_link')->nullable();
            $table->text('folder_link')->nullable();
            $table->string('state')->default('pending');
            $table->unsignedInteger('attempts')->default(0);
            $table->string('error_code')->nullable();
            $table->text('error_message')->nullable();
            $table->timestamp('verified_at')->nullable();
            $table->timestamps();

            $table->unique(['drive_submission_delivery_id', 'file_key'], 'drive_delivery_file_unique');
            $table->unique('identity_marker');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_submission_files');
        Schema::dropIfExists('drive_submission_deliveries');
    }
};
