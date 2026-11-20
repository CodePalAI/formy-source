<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->enum('signing_document_type', ['general', 'will'])->default('general');
            // Defaults only: existing preferences and participant snapshots stay unchanged.
            $table->boolean('require_signer_identity_verification')->default(true)->change();
            $table->json('pdf_settings')->nullable()->default('{"include_signature_certificate":true}')->change();
        });
        Schema::table('form_signing_steps', function (Blueprint $table) {
            // Null selects the action-specific model default; stored false remains an opt-out.
            $table->boolean('require_identity_verification')->nullable()->default(null)->change();
        });
    }

    public function down(): void
    {
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->boolean('require_identity_verification')->nullable()->default(false)->change();
        });
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('signing_document_type');
            $table->boolean('require_signer_identity_verification')->default(false)->change();
            $table->json('pdf_settings')->nullable()->default(null)->change();
        });
    }
};
