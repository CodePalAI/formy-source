<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Add the per-form toggle that requires signers to verify their email
     * (one-time code) before a signature is accepted. Off by default so
     * existing forms are unaffected.
     */
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->boolean('require_signer_identity_verification')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('require_signer_identity_verification');
        });
    }
};
