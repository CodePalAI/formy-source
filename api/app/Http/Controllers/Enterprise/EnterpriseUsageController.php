<?php

namespace App\Http\Controllers\Enterprise;

use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseUsage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The customer's own view of their enterprise contract: the pooled AI and
 * SMS/WhatsApp meters every member sees, and the breakdown and ledger export
 * their admins see.
 *
 * Members of a workspace no contract covers get `{enterprise: null}`, so the
 * client can ask unconditionally.
 */
class EnterpriseUsageController extends Controller
{
    public function __construct(
        private readonly EnterpriseUsage $usage,
        private readonly EnterpriseContracts $contracts,
    ) {}

    public function show(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('view', $workspace);

        return response()->json([
            'enterprise' => $this->usage->forWorkspace($workspace, $request->user()),
        ]);
    }

    public function breakdown(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('view', $workspace);

        $validated = $request->validate([
            'by' => ['required', 'string', Rule::in(EnterpriseUsage::BREAKDOWN_DIMENSIONS)],
            'metric' => ['nullable', 'string', Rule::in(EnterpriseContract::POOLED_METRICS)],
        ]);

        [$contract, $workspaceIds] = $this->scope($request->user(), $workspace);
        $metric = $validated['metric'] ?? EnterpriseContract::METRIC_AI;

        return response()->json([
            'scope' => $workspaceIds === null ? 'customer' : 'workspace',
            'metric' => $metric,
            'by' => $validated['by'],
            'data' => $this->usage->breakdown($contract, $metric, $validated['by'], $workspaceIds),
        ]);
    }

    public function export(Request $request, Workspace $workspace): StreamedResponse
    {
        $this->authorize('view', $workspace);

        $validated = $request->validate([
            'metric' => ['nullable', 'string', Rule::in(EnterpriseContract::POOLED_METRICS)],
        ]);

        [$contract, $workspaceIds] = $this->scope($request->user(), $workspace);
        $metric = $validated['metric'] ?? EnterpriseContract::METRIC_AI;
        $filename = sprintf('formy-usage-%s-%s.csv', str_replace('_', '-', $metric), now()->format('Y-m-d'));

        return response()->streamDownload(function () use ($contract, $metric, $workspaceIds): void {
            $out = fopen('php://output', 'w');
            $this->usage->writeCsv($out, $contract, $metric, $workspaceIds, withEmails: $workspaceIds === null);
            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'no-store',
        ]);
    }

    /**
     * The contract and how far the viewer may see into it: the whole
     * organisation for a customer admin, their own workspace for a workspace
     * admin, nothing for anyone else.
     *
     * @return array{0: EnterpriseContract, 1: list<int>|null}
     */
    private function scope(User $user, Workspace $workspace): array
    {
        $contract = $this->usage->contractFor($workspace);
        abort_if($contract === null, 404);

        if ($this->contracts->isCustomerAdmin($user, (int) $contract->enterprise_customer_id)) {
            return [$contract, null];
        }

        abort_unless((bool) $workspace->isAdminUser($user), 403);

        return [$contract, [(int) $workspace->id]];
    }
}
