<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        // Change insert defaults only. Saved choices and participant snapshots
        // must not change when this migration reaches an existing installation.
        Schema::table('forms', function (Blueprint $table) {
            $table->boolean('require_signer_identity_verification')->default(false)->change();
        });
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->boolean('require_identity_verification')->nullable()->default(false)->change();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->boolean('require_signer_identity_verification')->default(true)->change();
        });
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->boolean('require_identity_verification')->nullable()->default(null)->change();
        });
    }
};
