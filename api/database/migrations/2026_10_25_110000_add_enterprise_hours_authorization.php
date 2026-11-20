<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('enterprise_hours_entries', function (Blueprint $table) {
            // Existing entries retain their original non-billable categories.
            $table->unsignedSmallInteger('accounting_version')->default(1);
            $table->unsignedInteger('approved_half_hours')->nullable();
            $table->unsignedBigInteger('approved_hour_rate_agorot')->nullable();
            $table->unsignedInteger('legacy_overage_half_hours')->nullable();
            $table->json('history')->nullable();
        });
        DB::statement('UPDATE enterprise_hours_entries SET approved_hour_rate_agorot = (SELECT hour_rate_agorot FROM enterprise_contracts WHERE enterprise_contracts.id = enterprise_hours_entries.enterprise_contract_id)');
        DB::table('enterprise_contracts')->orderBy('id')->chunkById(100, function ($contracts) {
            foreach ($contracts as $contract) {
                $quotas = json_decode($contract->quotas ?? '{}', true, flags: JSON_THROW_ON_ERROR);
                $remaining = isset($quotas['hours']) ? max(0, (int) $quotas['hours'] * 2) : null;
                $entries = DB::table('enterprise_hours_entries')->where('enterprise_contract_id', $contract->id)
                    ->where('deduct_from', 'bank')->where('status', '!=', 'cancelled')
                    ->whereNotIn('category', ['bugfix', 'support', 'onboarding', 'training'])
                    ->orderByRaw('COALESCE(completed_at, updated_at, created_at)')
                    ->orderBy('id')->get(['id', 'actual_half_hours']);
                foreach ($entries as $entry) {
                    $actual = (int) ($entry->actual_half_hours ?? 0);
                    $bank = $remaining === null ? $actual : min($actual, $remaining);
                    DB::table('enterprise_hours_entries')->where('id', $entry->id)
                        ->update(['legacy_overage_half_hours' => $actual - $bank]);
                    if ($remaining !== null) {
                        $remaining -= $bank;
                    }
                }
            }
        });
    }

    public function down(): void
    {
        Schema::table('enterprise_hours_entries', function (Blueprint $table) {
            $table->dropColumn(['accounting_version', 'approved_half_hours', 'approved_hour_rate_agorot', 'legacy_overage_half_hours', 'history']);
        });
    }
};
