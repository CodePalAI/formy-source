<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Http\Requests\Enterprise\ContractReadinessRequest;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseContractDocument;
use App\Models\Evidence\EvidenceStepUp;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A customer's contracts: drafted from the quote, edited, activated when the
 * PO arrives, renewed into the next draft or cancelled, with the quote, PO
 * and invoice kept beside them.
 *
 * Changes to what the customer pays or gets, and activation, need a money
 * step-up; cancelling needs a destructive one.
 */
class ContractController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(
        private readonly EnterpriseContractLifecycle $lifecycle,
        private readonly EnterpriseAdminView $view,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    public function store(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate(['readiness' => ['prohibited']] + $this->rules());

        $contract = $this->lifecycle->draft($model, $data);
        $this->audit('enterprise.contract.create', $model, "Draft contract {$contract->quote_number} created", [
            'after' => self::auditable($data),
        ], $contract);

        return response()->json(['data' => $this->view->contract($contract)], 201);
    }

    public function show(EnterpriseContract $contract): JsonResponse
    {
        return response()->json(['data' => $this->view->contract($contract)]);
    }

    public function update(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate($this->rules() + [
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        unset($data['step_up_id'], $data['target']);

        $probe = (clone $contract)->fill(Arr::only($data, EnterpriseContractLifecycle::EDITABLE_FIELDS));
        $changesMoney = array_intersect(array_keys($probe->getDirty()), EnterpriseContractLifecycle::MONEY_FIELDS);
        if ($changesMoney !== [] && $contract->status !== EnterpriseContract::STATUS_DRAFT) {
            $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, 'contract:' . $contract->id);
        }

        $before = $this->view->contract($contract);
        $updated = $this->lifecycle->update($contract, $data, $request->user());
        $this->audit('enterprise.contract.update', $updated->customer, "Contract {$updated->quote_number} updated", [
            'fields' => array_keys($data),
            'before' => array_intersect_key($before, $data),
            'after' => array_intersect_key($this->view->contract($updated), $data),
        ], $updated);

        return response()->json(['data' => $this->view->contract($updated)]);
    }

    public function activate(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after:starts_at'],
            'po_number' => ['nullable', 'string', 'max:64'],
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, 'contract:' . $contract->id);

        $activated = $this->lifecycle->activate(
            $contract,
            isset($data['starts_at']) ? CarbonImmutable::parse($data['starts_at']) : null,
            isset($data['ends_at']) ? CarbonImmutable::parse($data['ends_at']) : null,
            $request->user(),
            $data['po_number'] ?? null,
        );
        $this->audit('enterprise.contract.activate', $activated->customer, "Contract {$activated->quote_number} activated", [
            'starts_at' => $activated->starts_at?->toIso8601String(),
            'ends_at' => $activated->ends_at?->toIso8601String(),
            'po_number' => $activated->po_number,
            'readiness_version' => $activated->readiness_version,
            'activation_readiness' => $activated->activation_readiness,
        ], $activated);

        return response()->json(['data' => $this->view->contract($activated)]);
    }

    public function cancel(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'max:500'],
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, 'contract:' . $contract->id);

        $cancelled = $this->lifecycle->cancel($contract, $data['reason']);
        $this->audit('enterprise.contract.cancel', $cancelled->customer, "Contract {$cancelled->quote_number} cancelled", [
            'reason' => $data['reason'],
        ], $cancelled);

        return response()->json(['data' => $this->view->contract($cancelled)]);
    }

    public function renew(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate(Arr::only($this->rules(), ['quotas', 'quotas.*']));
        $next = $this->lifecycle->renew($contract, $data['quotas'] ?? []);
        $this->audit('enterprise.contract.renew', $contract->customer, "Renewal draft created from contract {$contract->quote_number}", [
            'renewal_id' => $next->id,
            'quota_overrides' => $data['quotas'] ?? [],
            'resulting_quotas' => (array) $next->quotas,
        ], $contract);

        return response()->json(['data' => $this->view->contract($next)], 201);
    }

    public function uploadDocument(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'kind' => ['required', Rule::in(EnterpriseContractDocument::KINDS)],
            'title' => ['required', 'string', 'max:191'],
            'file' => ['required', 'file', 'max:20480', 'mimes:pdf,doc,docx,xls,xlsx,png,jpg,jpeg,txt,eml,msg'],
        ]);

        $file = $request->file('file');
        $disk = self::disk();
        $path = 'enterprise/' . $contract->enterprise_customer_id . '/' . Str::uuid()->toString() . '.' . strtolower((string) $file->getClientOriginalExtension());
        Storage::disk($disk)->putFileAs(dirname($path), $file, basename($path));

        $document = EnterpriseContractDocument::query()->create([
            'enterprise_customer_id' => $contract->enterprise_customer_id,
            'enterprise_contract_id' => $contract->id,
            'kind' => $data['kind'],
            'title' => $data['title'],
            'disk' => $disk,
            'path' => $path,
            'mime' => $file->getMimeType(),
            'size' => $file->getSize(),
            'sha256' => hash_file('sha256', $file->getRealPath()),
            'uploaded_by_id' => $request->user()?->id,
        ]);
        $this->audit('enterprise.document.upload', $contract->customer, "Document {$document->title} uploaded", [
            'document_id' => $document->id,
            'kind' => $document->kind,
        ], $contract);

        return response()->json(['data' => EnterpriseAdminView::document($document)], 201);
    }

    public function downloadDocument(EnterpriseContractDocument $document): StreamedResponse
    {
        $this->audit('enterprise.document.download', $document->customer, "Document {$document->title} downloaded", [
            'document_id' => $document->id,
        ]);

        $extension = pathinfo((string) $document->path, PATHINFO_EXTENSION);
        $name = Str::slug($document->title) ?: 'document';

        return Storage::disk($document->disk)->download($document->path, $name . ($extension === '' ? '' : '.' . $extension));
    }

    public static function disk(): string
    {
        return (string) (config('enterprise.disk') ?: config('filesystems.default', 'local'));
    }

    /** @return array<string, list<mixed>> */
    private function rules(): array
    {
        $weights = array_keys((array) config('enterprise.ai_weights', []));

        return [
            'quote_number' => ['sometimes', 'nullable', 'string', 'max:64'],
            'starts_at' => ['sometimes', 'nullable', 'date'],
            'ends_at' => ['sometimes', 'nullable', 'date'],
            'auto_renew' => ['sometimes', 'boolean'],
            'renewal_notice_days' => ['sometimes', 'integer', 'between:0,365'],
            'grace_days' => ['sometimes', 'integer', 'between:0,365'],
            'export_days' => ['sometimes', 'integer', 'between:0,365'],
            'price_agorot' => ['sometimes', 'integer', 'min:0', 'max:100000000000'],
            'vat_bp' => ['sometimes', 'integer', 'between:0,10000'],
            'payment_terms' => ['sometimes', 'string', 'max:32'],
            'po_number' => ['sometimes', 'nullable', 'string', 'max:64'],
            'invoice_number' => ['sometimes', 'nullable', 'string', 'max:64'],
            'invoiced_at' => ['sometimes', 'nullable', 'date'],
            'paid_at' => ['sometimes', 'nullable', 'date'],
            'tier' => ['sometimes', Rule::in((array) config('plans.tier_order', [PlanPolicy::TIER_ENTERPRISE]))],
            'features' => ['sometimes', 'array:' . implode(',', EnterpriseContract::FEATURES)],
            'features.*' => ['boolean'],
            'quotas' => ['sometimes', 'array:ai_units,messages,responses_per_month,hours,support_hours'],
            'quotas.*' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'ai_weights' => ['sometimes', 'nullable', 'array:' . implode(',', $weights)],
            'ai_weights.*' => ['integer', 'between:0,1000'],
            'ai_overage_policy' => ['sometimes', Rule::in([EnterpriseContract::OVERAGE_PAUSE, EnterpriseContract::OVERAGE_ALLOW])],
            'ai_pack_units' => ['sometimes', 'integer', 'min:1', 'max:1000000'],
            'ai_pack_price_agorot' => ['sometimes', 'integer', 'min:0', 'max:100000000000'],
            'hour_rate_agorot' => ['sometimes', 'integer', 'min:0', 'max:100000000'],
            'auto_link_new_workspaces' => ['sometimes', 'boolean'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:5000'],
        ] + (new ContractReadinessRequest())->rules();
    }
}
