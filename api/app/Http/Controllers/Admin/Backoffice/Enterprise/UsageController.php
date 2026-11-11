<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Evidence\EvidenceStepUp;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseCosts;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Enterprise\EnterpriseUsage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A contract's pooled usage for staff: the meters, the breakdowns, the
 * ledger and its export, the packs and adjustments that move the limit, and
 * the manual AI pause.
 */
class UsageController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(
        private readonly EnterpriseUsage $usage,
        private readonly EnterpriseQuota $quota,
        private readonly EnterpriseContractLifecycle $lifecycle,
        private readonly EnterpriseAlerts $alerts,
        private readonly EnterpriseCosts $costs,
        private readonly EnterpriseContracts $contracts,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    public function summary(EnterpriseContract $contract): JsonResponse
    {
        return response()->json([
            'data' => $this->usage->summary($contract) + [
                'forecast' => $this->costs->forecast($contract),
                'series' => $this->costs->series($contract),
                'cost' => $this->costs->aiCost($contract),
            ],
        ]);
    }

    public function breakdown(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'metric' => ['required', Rule::in(EnterpriseContract::POOLED_METRICS)],
            'by' => ['required', Rule::in(EnterpriseUsage::BREAKDOWN_DIMENSIONS)],
            'all_periods' => ['sometimes', 'boolean'],
        ]);

        return response()->json([
            'data' => $this->usage->breakdown($contract, $data['metric'], $data['by'], null, (bool) ($data['all_periods'] ?? false)),
        ]);
    }

    public function ledger(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'metric' => ['required', Rule::in(EnterpriseContract::POOLED_METRICS)],
            'workspace_id' => ['sometimes', 'nullable', 'integer'],
            'user_id' => ['sometimes', 'nullable', 'integer'],
            'operation' => ['sometimes', 'nullable', 'string', 'max:48'],
            'status' => ['sometimes', 'nullable', Rule::in([EnterpriseUsageLedgerEntry::STATUS_CHARGED, EnterpriseUsageLedgerEntry::STATUS_REFUNDED])],
            'all_periods' => ['sometimes', 'boolean'],
            'per_page' => ['sometimes', 'integer', 'between:10,200'],
        ]);

        $page = $this->usage->ledgerQuery($contract, $data['metric'], null, (bool) ($data['all_periods'] ?? false))
            ->reorder()
            ->orderByDesc('id')
            ->when($data['workspace_id'] ?? null, fn ($query, $id) => $query->where('workspace_id', $id))
            ->when($data['user_id'] ?? null, fn ($query, $id) => $query->where('user_id', $id))
            ->when($data['operation'] ?? null, fn ($query, $operation) => $query->where('operation', $operation))
            ->when($data['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->paginate((int) ($data['per_page'] ?? 50));

        return response()->json([
            'data' => collect($page->items())
                ->map(fn (EnterpriseUsageLedgerEntry $entry) => EnterpriseAdminView::ledgerEntry($entry))
                ->values()
                ->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    public function export(Request $request, EnterpriseContract $contract): StreamedResponse
    {
        $data = $request->validate([
            'metric' => ['required', Rule::in(EnterpriseContract::POOLED_METRICS)],
            'all_periods' => ['sometimes', 'boolean'],
        ]);
        $customer = $contract->customer;
        $this->audit('enterprise.usage.export', $customer, "Usage ledger exported ({$data['metric']})", ['metric' => $data['metric']], $contract);

        $name = Str::slug((string) $customer->slug) . '-' . $data['metric'] . '-' . now()->format('Y-m-d') . '.csv';

        return response()->streamDownload(function () use ($contract, $data) {
            $out = fopen('php://output', 'wb');
            $this->usage->writeCsv($out, $contract, $data['metric'], null, true, (bool) ($data['all_periods'] ?? false));
            fclose($out);
        }, $name, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    public function grants(EnterpriseContract $contract): JsonResponse
    {
        return response()->json([
            'data' => $contract->grants()
                ->with('createdBy:id,name,email')
                ->orderByDesc('id')
                ->get()
                ->map(fn (EnterpriseQuotaGrant $grant) => EnterpriseAdminView::grant($grant))
                ->values()
                ->all(),
        ]);
    }

    /**
     * Add a pack of AI requests, or adjust either pool up or down with a
     * reason. Packs are priced from the contract unless staff set a price.
     */
    public function storeGrant(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'metric' => ['required', Rule::in(EnterpriseContract::POOLED_METRICS)],
            'kind' => ['required', Rule::in([EnterpriseQuotaGrant::KIND_PACK, EnterpriseQuotaGrant::KIND_ADJUSTMENT])],
            'packs' => ['required_if:kind,pack', 'nullable', 'integer', 'between:1,100'],
            'units' => ['required_if:kind,adjustment', 'nullable', 'integer', 'between:-1000000,1000000', 'not_in:0'],
            'price_agorot' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000000000'],
            'invoice_ref' => ['sometimes', 'nullable', 'string', 'max:64'],
            'reason' => ['required_if:kind,adjustment', 'nullable', 'string', 'max:500'],
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        if ($data['kind'] === EnterpriseQuotaGrant::KIND_PACK && $data['metric'] !== EnterpriseContract::METRIC_AI) {
            throw ValidationException::withMessages(['kind' => trans('enterprise.errors.pack_ai_only')]);
        }
        if ($contract->quota($data['metric']) === null) {
            throw ValidationException::withMessages(['metric' => trans('enterprise.errors.metric_not_limited')]);
        }
        if (! $this->contracts->poolIsOpen($contract)) {
            throw ValidationException::withMessages(['kind' => $contract->phase() === EnterpriseContract::PHASE_DRAFT
                ? trans('enterprise.errors.pool_not_started')
                : trans('enterprise.errors.pool_closed')]);
        }
        $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, 'contract:' . $contract->id);

        $pack = $data['kind'] === EnterpriseQuotaGrant::KIND_PACK;
        $packs = $pack ? (int) $data['packs'] : null;
        $units = $pack ? $packs * (int) $contract->ai_pack_units : (int) $data['units'];
        $price = array_key_exists('price_agorot', $data) && $data['price_agorot'] !== null
            ? (int) $data['price_agorot']
            : ($pack ? $packs * (int) $contract->ai_pack_price_agorot : null);

        $before = $this->quota->snapshot($contract, $data['metric']);
        if ($units < 0 && (int) $before['limit'] + $units < 0) {
            throw ValidationException::withMessages(['units' => trans('enterprise.errors.adjustment_below_zero')]);
        }

        $grant = $this->quota->addGrant($contract, $data['metric'], $data['kind'], $units, [
            'packs' => $packs,
            'price_agorot' => $price,
            'invoice_ref' => $data['invoice_ref'] ?? null,
            'reason' => $data['reason'] ?? null,
        ], $request->user());

        if ($units !== 0) {
            $this->alerts->armAfterGrant($contract, $data['metric'], $before['limited'] ? (int) $before['limit'] : null);
            if ($units < 0) {
                // A lower limit may cross a threshold now, not at the next charge.
                $this->alerts->evaluate($contract->refresh());
            }
        }
        $this->audit('enterprise.grant.' . $data['kind'], $contract->customer, "{$units} {$data['metric']} " . ($pack ? "in {$packs} pack(s)" : 'adjustment'), [
            'grant_id' => $grant->id,
            'metric' => $data['metric'],
            'units' => $units,
            'packs' => $packs,
            'price_agorot' => $price,
            'reason' => $data['reason'] ?? null,
        ], $contract);

        return response()->json([
            'data' => EnterpriseAdminView::grant($grant->load('createdBy:id,name,email')),
            'summary' => $this->usage->summary($contract->refresh()),
        ], 201);
    }

    public function pauseAi(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);
        $paused = $this->lifecycle->pauseAi($contract, $data['reason'] ?? null);
        $this->audit('enterprise.ai.pause', $paused->customer, 'AI paused', ['reason' => $data['reason'] ?? null], $paused);

        return response()->json(['data' => $this->usage->summary($paused)]);
    }

    public function resumeAi(EnterpriseContract $contract): JsonResponse
    {
        $resumed = $this->lifecycle->resumeAi($contract);
        $this->audit('enterprise.ai.resume', $resumed->customer, 'AI resumed', [], $resumed);

        return response()->json(['data' => $this->usage->summary($resumed)]);
    }
}
