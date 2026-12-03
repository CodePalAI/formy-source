<?php

use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->unsignedInteger('entitlement_revision')->default(1);
        });
        Schema::table('workspaces', function (Blueprint $table): void {
            $table->unsignedInteger('entitlement_revision')->default(1);
        });
        Schema::create('native_entitlement_policy_state', function (Blueprint $table): void {
            $table->unsignedSmallInteger('id')->primary();
            $table->unsignedInteger('writer_generation');
            $table->unsignedInteger('operator_revision');
            $table->unsignedInteger('global_flag_revision');
            $table->string('config_fingerprint', 64);
            $table->timestamps();
        });
        DB::table('native_entitlement_policy_state')->insert([
            'id' => 1,
            'writer_generation' => EntitlementProfile::WRITER_GENERATION,
            'operator_revision' => 1,
            'global_flag_revision' => 1,
            'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function down(): void
    {
        Schema::dropIfExists('native_entitlement_policy_state');
        Schema::table('workspaces', fn (Blueprint $table) => $table->dropColumn('entitlement_revision'));
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('entitlement_revision'));
    }
};
