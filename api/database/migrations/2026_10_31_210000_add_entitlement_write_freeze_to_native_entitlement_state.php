<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The entitlement write freeze a re-seal holds instead of draining the
 * writers (App\Service\Plans\NativeEntitlementFreeze). Both columns are null
 * when nothing is frozen; a freeze whose `writes_frozen_until` has passed is
 * not one, so a crashed deploy cannot hold billing frozen for good.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('native_entitlement_policy_state', function (Blueprint $table): void {
            $table->timestamp('writes_frozen_until')->nullable();
            $table->string('writes_frozen_by', 120)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('native_entitlement_policy_state', function (Blueprint $table): void {
            $table->dropColumn(['writes_frozen_until', 'writes_frozen_by']);
        });
    }
};
