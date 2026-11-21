<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // One-time onboarding "activation" checks run by
            // `formy:send-activation-webhooks`. Each column stores when the
            // matching time-window check ran for the user, so the webhook is
            // evaluated at most once per window (idempotent drip).
            $table->timestamp('activation_1h_checked_at')->nullable();
            $table->timestamp('activation_1d_checked_at')->nullable();
        });

        // Mark every pre-existing user as already "checked" so turning the
        // feature on never retroactively fires onboarding webhooks for old
        // accounts. Only users created from here on flow through the windows.
        DB::table('users')->update([
            'activation_1h_checked_at' => now(),
            'activation_1d_checked_at' => now(),
        ]);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['activation_1h_checked_at', 'activation_1d_checked_at']);
        });
    }
};
