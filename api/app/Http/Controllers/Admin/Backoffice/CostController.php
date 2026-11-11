<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Costs\ApiCostProvider;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Costs\CostMonitor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;

/**
 * `/admin/costs`: what Formy spends with its vendors, how much is left, and
 * when to top up. See docs/admin-costs-runbook.md.
 *
 * Every number comes from the server-side checks in CostMonitor; nothing a
 * vendor sent reaches the browser except the figures themselves, and no key
 * ever does. Opening the page re-checks only vendors whose last check is
 * older than fifteen minutes; "refresh now" re-checks all of them, at most
 * once a minute.
 */
class CostController extends Controller
{
    private const REFRESH_KEY = 'costs:refresh-cooldown';

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(CostMonitor $monitor): JsonResponse
    {
        $monitor->ensureFresh();

        return response()->json(['data' => $monitor->overview()]);
    }

    /** The badge on the Costs tab and the banner on the overview. */
    public function summary(CostMonitor $monitor): JsonResponse
    {
        return response()->json(['data' => $monitor->summary()]);
    }

    public function refresh(CostMonitor $monitor): JsonResponse
    {
        $cooldown = max(10, (int) config('costs.refresh_cooldown_seconds', 60));

        if (! Cache::add(self::REFRESH_KEY, now()->toIso8601String(), $cooldown)) {
            return response()->json([
                'message' => trans('costs.refresh_cooldown'),
                'code' => 'refresh_cooldown',
                'retry_after' => $cooldown,
            ], 429)->header('Retry-After', (string) $cooldown);
        }

        $checked = $monitor->refresh(force: true);

        AdminAuditLogger::log(
            'admin.costs_refreshed',
            summary: 'API costs refreshed',
            meta: ['checked' => array_keys($checked)],
        );

        return response()->json(['data' => $monitor->overview() + ['checked' => array_keys($checked)]]);
    }

    /** Thresholds and budgets for one vendor. A null value goes back to the default. */
    public function updateSettings(Request $request, CostMonitor $monitor, string $provider): JsonResponse
    {
        $definition = $monitor->provider($provider);
        abort_if($definition === null, 404);

        $rules = CostMonitor::thresholdRules($definition->billing());
        $data = $request->validate(['thresholds' => 'required|array'] + collect($rules)
            ->mapWithKeys(fn ($rule, $key) => ["thresholds.{$key}" => $rule])
            ->all());

        $unknown = array_diff(array_keys($data['thresholds']), array_keys($rules));
        if ($unknown !== []) {
            throw ValidationException::withMessages(['thresholds' => trans('costs.unknown_threshold')]);
        }

        $state = ApiCostProvider::for($provider);
        $before = (array) ($state->settings ?? []);
        $settings = $before;
        foreach ($data['thresholds'] as $key => $value) {
            if ($value === null) {
                unset($settings[$key]);
            } else {
                $settings[$key] = (float) $value;
            }
        }

        $merged = $monitor->thresholds($definition, $state->fill(['settings' => $settings]));
        foreach ([['low_balance', 'critical_balance'], ['runway_low_days', 'runway_critical_days']] as [$low, $critical]) {
            if (isset($merged[$low], $merged[$critical]) && $merged[$critical] > $merged[$low]) {
                throw ValidationException::withMessages(["thresholds.{$critical}" => trans('costs.threshold_order')]);
            }
        }
        if (isset($merged['quota_low_percent'], $merged['quota_critical_percent']) && $merged['quota_low_percent'] > $merged['quota_critical_percent']) {
            throw ValidationException::withMessages(['thresholds.quota_low_percent' => trans('costs.threshold_order')]);
        }

        $state->forceFill(['settings' => $settings === [] ? null : $settings])->save();
        Cache::forget(CostMonitor::SUMMARY_CACHE_KEY);

        AdminAuditLogger::log(
            'admin.costs_thresholds_updated',
            targetType: $state,
            summary: "Cost thresholds changed for {$provider}",
            meta: ['provider' => $provider, 'before' => $before, 'after' => $settings],
        );

        return response()->json(['data' => $monitor->overview()]);
    }

    /**
     * For a vendor with no balance API: "the balance is X now" or "I topped
     * up X". A top-up is added to what is estimated to remain.
     */
    public function recordBalance(Request $request, CostMonitor $monitor, string $provider): JsonResponse
    {
        $definition = $monitor->provider($provider);
        abort_if($definition === null || ! $definition->acceptsManualBalance(), 404);

        $data = $request->validate([
            'mode' => 'required|in:balance,top_up',
            'amount' => 'required|numeric|min:0|max:100000000',
        ]);

        $amount = round((float) $data['amount'], 4);
        if ($data['mode'] === 'top_up') {
            // A top-up lands on what is left now, not at the last check.
            $monitor->refresh(force: true, only: [$provider]);
        }
        $previous = $monitor->estimatedBalance($provider);
        $balance = $data['mode'] === 'top_up' ? round(max(0, (float) ($previous ?? 0)) + $amount, 4) : $amount;

        $state = ApiCostProvider::for($provider);
        $state->forceFill([
            'manual_balance' => $balance,
            'manual_balance_at' => now(),
            'manual_balance_by' => $request->user()->id,
        ])->save();

        // Judge the new balance at once rather than at the next hourly check.
        $monitor->refresh(force: true, only: [$provider]);

        AdminAuditLogger::log(
            $data['mode'] === 'top_up' ? 'admin.costs_topped_up' : 'admin.costs_balance_recorded',
            targetType: $state,
            summary: $data['mode'] === 'top_up' ? "Top-up recorded for {$provider}" : "Balance recorded for {$provider}",
            meta: ['provider' => $provider, 'amount' => $amount, 'previous_estimate' => $previous, 'balance' => $balance],
        );

        return response()->json(['data' => $monitor->overview()]);
    }
}
