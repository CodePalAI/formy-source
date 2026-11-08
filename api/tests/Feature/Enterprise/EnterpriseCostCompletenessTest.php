<?php

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\AI\AiUsageEvent;
use App\Service\Enterprise\EnterpriseCosts;

function costCompletenessContract(): EnterpriseContract
{
    $customer = EnterpriseCustomer::query()->create(['slug' => 'cost-test', 'name' => 'Cost test']);

    return EnterpriseContract::query()->create([
        'enterprise_customer_id' => $customer->id,
        'price_agorot' => 840_000,
        'starts_at' => now()->startOfDay(),
        'ends_at' => now()->startOfDay()->addYear(),
        'quotas' => ['hours' => 20, 'support_hours' => 12, 'messages' => 0, 'ai_units' => 5000],
    ]);
}

it('reports unknown internal hourly costs as missing instead of profitable zero labour', function (mixed $input) {
    config(['enterprise.costs.internal_hour_ils' => $input]);
    $profit = app(EnterpriseCosts::class)->profitability(costCompletenessContract());
    expect($profit['incomplete'])->toBeTrue()
        ->and($profit['missing_inputs'])->toContain('internal_hour_ils')
        ->and($profit['costs']['hours_agorot'])->toBeNull()
        ->and($profit['costs']['total_agorot'])->toBeNull()
        ->and($profit['margin_agorot'])->toBeNull()
        ->and($profit['margin_percent'])->toBeNull()
        ->and($profit['assumptions']['internal_hour_ils'])->toBeNull()
        ->and($profit['infra_basis'])->toBe('assumption')
        ->and($profit['known_costs_agorot'])->toBe(280_000);
})->with([null, '', 'unknown', -1]);

it('honours a deliberately supplied zero hourly cost', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    $profit = app(EnterpriseCosts::class)->profitability(costCompletenessContract());
    expect($profit['incomplete'])->toBeFalse()
        ->and($profit['missing_inputs'])->toBe([])
        ->and($profit['costs']['hours_agorot'])->toBe(0)
        ->and($profit['margin_agorot'])->toBe(560_000);
});

it('prices all recorded work including support using the explicit fractional hourly input', function () {
    config(['enterprise.costs.internal_hour_ils' => 120.5]);
    $contract = costCompletenessContract();
    foreach (['feature', 'support', 'onboarding'] as $category) {
        EnterpriseHoursEntry::query()->create([
            'enterprise_contract_id' => $contract->id,
            'category' => $category, 'title' => 'Completed test work',
            'status' => 'done', 'deduct_from' => 'none', 'actual_half_hours' => 2,
        ]);
    }
    $profit = app(EnterpriseCosts::class)->profitability($contract);
    expect($profit['worked_hours'])->toEqual(3)
        ->and($profit['costs']['hours_agorot'])->toBe(36_150)
        ->and($profit['margin_agorot'])->toBe(523_850);
});

it('does not coerce other missing financial assumptions into zero', function (string $key) {
    config(['enterprise.costs.internal_hour_ils' => 0, "enterprise.costs.$key" => null]);
    $profit = app(EnterpriseCosts::class)->profitability(costCompletenessContract());
    expect($profit['missing_inputs'])->toContain($key)
        ->and($profit['costs']['total_agorot'])->toBeNull()
        ->and($profit['margin_agorot'])->toBeNull();
})->with(['infra_ils_per_year', 'usd_ils', 'sms_agorot', 'whatsapp_agorot']);

it('withholds a margin for unpriced AI calls while keeping known costs visible', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    $contract = costCompletenessContract();
    $workspace = $this->createUserWorkspace($this->createUser());
    EnterpriseCustomerWorkspace::query()->create([
        'enterprise_customer_id' => $contract->enterprise_customer_id,
        'workspace_id' => $workspace->id, 'linked_at' => $contract->starts_at,
    ]);
    foreach ([1_000_000, null] as $cost) {
        AiUsageEvent::query()->create([
            'workspace_id' => $workspace->id, 'operation' => 'studio_chat',
            'model' => 'test-model', 'outcome' => 'ok', 'duration_ms' => 1,
            'cost_micros' => $cost,
        ]);
    }
    $profit = app(EnterpriseCosts::class)->profitability($contract);
    expect($profit['missing_inputs'])->toContain('ai_pricing')
        ->and($profit['ai']['unpriced_calls'])->toBe(1)
        ->and($profit['costs']['ai_agorot'])->toBeNull()
        ->and($profit['known_costs_agorot'])->toBe(280_370)
        ->and($profit['margin_agorot'])->toBeNull();
});
