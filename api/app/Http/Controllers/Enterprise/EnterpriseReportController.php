<?php

namespace App\Http\Controllers\Enterprise;

use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseReport;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseQuarterlyReports;
use App\Service\Enterprise\EnterpriseUsage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The quarterly usage reports of the customer's contracts, for the customer's
 * admins: they cover the whole organisation, people by name and email, so
 * nobody else sees them.
 */
class EnterpriseReportController extends Controller
{
    public function __construct(
        private readonly EnterpriseUsage $usage,
        private readonly EnterpriseContracts $contracts,
        private readonly EnterpriseQuarterlyReports $reports,
    ) {
    }

    public function index(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('view', $workspace);
        $contract = $this->contract($request->user(), $workspace);

        return response()->json([
            'data' => $this->ready($contract)
                ->orderByDesc('period_start')
                ->get()
                ->map(fn (EnterpriseReport $report) => EnterpriseAdminView::report($report, forStaff: false))
                ->values()
                ->all(),
        ]);
    }

    public function download(Request $request, Workspace $workspace, string $report): StreamedResponse
    {
        $this->authorize('view', $workspace);
        $contract = $this->contract($request->user(), $workspace);
        $format = $request->validate(['format' => ['nullable', 'string', Rule::in(['pdf', 'xlsx'])]])['format'] ?? 'pdf';

        $model = $this->ready($contract)->whereKey((int) $report)->first();
        $file = $model === null ? null : $this->reports->file($model, $format);
        abort_if($file === null, 404);

        return Storage::disk($file['disk'])->download($file['path'], $file['name'], [
            'Content-Type' => $file['mime'],
            'Cache-Control' => 'no-store',
        ]);
    }

    private function contract(User $user, Workspace $workspace): EnterpriseContract
    {
        $contract = $this->usage->contractFor($workspace);
        abort_if($contract === null, 404);
        abort_unless($this->contracts->isCustomerAdmin($user, (int) $contract->enterprise_customer_id), 403);

        return $contract;
    }

    /** Ready reports of every contract the customer has had. */
    private function ready(EnterpriseContract $contract): Builder
    {
        return EnterpriseReport::query()
            ->whereIn('enterprise_contract_id', EnterpriseContract::query()
                ->where('enterprise_customer_id', $contract->enterprise_customer_id)
                ->select('id'))
            ->where('status', EnterpriseReport::STATUS_READY);
    }
}
