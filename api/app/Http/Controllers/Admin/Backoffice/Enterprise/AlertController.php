<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseAlert;
use App\Models\Enterprise\EnterpriseContract;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseCosts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The contract's alerts (AI and messages at 80% and 100%, the hours bank,
 * responses above the coordinated volume, renewal), who receives them, a
 * resend and a test send, and the profitability estimate.
 */
class AlertController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(
        private readonly EnterpriseAlerts $alerts,
        private readonly EnterpriseCosts $costs,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(EnterpriseContract $contract): JsonResponse
    {
        $customer = $contract->customer;

        return response()->json([
            'data' => $contract->alerts()
                ->orderByDesc('id')
                ->limit(200)
                ->get()
                ->map(fn (EnterpriseAlert $alert) => EnterpriseAdminView::alert($alert))
                ->values()
                ->all(),
            'recipients' => EnterpriseAlerts::recipients($customer),
            'thresholds' => EnterpriseAlerts::thresholds(),
        ]);
    }

    public function resend(EnterpriseAlert $alert): JsonResponse
    {
        $sent = $this->alerts->resend($alert);
        $contract = $alert->contract;
        $this->audit('enterprise.alert.resend', $contract->customer, "Alert {$alert->metric} {$alert->threshold} resent", [
            'alert_id' => $alert->id,
            'recipients' => $sent,
        ], $contract);

        return response()->json(['data' => EnterpriseAdminView::alert($alert->refresh()), 'sent' => $sent]);
    }

    public function test(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate(['email' => ['nullable', 'email']]);
        $email = $data['email'] ?? $request->user()->email;
        $this->alerts->sendTest($contract, $email);
        $this->audit('enterprise.alert.test', $contract->customer, "Test alert sent to {$email}", ['email' => $email], $contract);

        return response()->json(['ok' => true, 'email' => $email]);
    }

    public function evaluate(EnterpriseContract $contract): JsonResponse
    {
        $raised = $this->alerts->evaluate($contract, null, true);
        $this->audit('enterprise.alert.evaluate', $contract->customer, "Alerts evaluated ({$raised} raised)", ['raised' => $raised], $contract);

        return response()->json(['raised' => $raised]);
    }

    public function profitability(EnterpriseContract $contract): JsonResponse
    {
        return response()->json(['data' => $this->costs->profitability($contract)]);
    }
}
