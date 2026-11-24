<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('enterprise_contracts', function (Blueprint $table) {
            // Null identifies pre-existing contracts; do not backfill approvals.
            $table->unsignedSmallInteger('readiness_version')->nullable();
            $table->json('readiness')->nullable();
            $table->json('activation_readiness')->nullable();
            $table->string('payment_terms', 32)->default('eom_30')->change();
        });
    }

    public function down(): void
    {
        Schema::table('enterprise_contracts', function (Blueprint $table) {
            $table->dropColumn(['readiness_version', 'readiness', 'activation_readiness']);
            $table->string('payment_terms', 32)->default('net_30')->change();
        });
    }
};
