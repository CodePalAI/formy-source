<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Jobs\Enterprise\EvaluateEnterpriseAlerts;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Evidence\EvidenceStepUp;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseHoursBank;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The contract's bank of development hours. Every request starts as a
 * written estimate, the customer approves it (who, or a reference), the work
 * is done within the approved cap. Support has its own allowance; extra
 * support and additional onboarding/training require separate written approval.
 */
class HoursController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(private readonly EnterpriseHoursBank $hours)
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(EnterpriseContract $contract): JsonResponse
    {
        return response()->json([
            'data' => $contract->hoursEntries()
                ->with(['createdBy:id,name,email', 'workspace:id,name'])
                ->orderByDesc('id')
                ->get()
                ->map(fn (EnterpriseHoursEntry $entry) => EnterpriseAdminView::hoursEntry($entry))
                ->values()
                ->all(),
            'summary' => $this->hours->summary($contract),
            'hour_rate_agorot' => (int) $contract->hour_rate_agorot,
        ]);
    }

    public function store(Request $request, EnterpriseContract $contract): JsonResponse
    {
        // The contract is the reason a request is refused, so it is named before any field.
        $this->hours->assertAcceptsRequests($contract);
        $data = $request->validate($this->rules(true));
        $entry = $this->hours->create($contract, $data, $request->user());
        $this->audit('enterprise.hours.create', $contract->customer, "Hours estimate: {$entry->title}", [
            'entry_id' => $entry->id,
            'category' => $entry->category,
            'estimate_half_hours' => $entry->estimate_half_hours,
        ], $contract);

        return $this->entry($entry, 201);
    }

    public function update(Request $request, EnterpriseHoursEntry $entry): JsonResponse
    {
        $data = $request->validate($this->rules(false) + [
            'actual_hours' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:50000'],
            'approved_by_name' => ['sometimes', 'nullable', 'string', 'max:191'],
            'approval_ref' => ['sometimes', 'nullable', 'string', 'max:191'],
        ]);
        $before = EnterpriseAdminView::hoursEntry($entry);
        $updated = $this->hours->update($entry, $data, $request->user());
        $this->audit('enterprise.hours.update', $updated->contract->customer, "Hours entry updated: {$updated->title}", [
            'entry_id' => $updated->id,
            'fields' => array_keys($data),
            'before' => array_intersect_key($before, array_flip(['estimate_hours', 'actual_hours', 'category', 'deduct_from'])),
        ], $updated->contract);
        $this->evaluate($updated);

        return $this->entry($updated);
    }

    /**
     * Move an entry along: approve (with who approved it or a reference),
     * start, finish (with the actual time) or cancel.
     */
    public function transition(Request $request, EnterpriseHoursEntry $entry): JsonResponse
    {
        $data = $request->validate([
            'status' => ['required', Rule::in(EnterpriseHoursEntry::STATUSES)],
            'approval_scope' => [Rule::requiredIf($request->input('status') === 'approved'), 'string', 'size:64'],
            'approved_by_name' => ['sometimes', 'nullable', 'string', 'max:191'],
            'approval_ref' => ['sometimes', 'nullable', 'string', 'max:191'],
            'approval_document_id' => ['sometimes', 'nullable', 'integer', Rule::exists('enterprise_contract_documents', 'id')
                ->where('enterprise_customer_id', $entry->contract->enterprise_customer_id)],
            'actual_hours' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:50000'],
        ]);
        $from = $entry->status;

        $moved = $this->hours->transition($entry, $data['status'], $data, $request->user());
        $this->audit('enterprise.hours.' . $data['status'], $moved->contract->customer, "Hours entry {$from} → {$moved->status}: {$moved->title}", [
            'entry_id' => $moved->id,
            'from' => $from,
            'to' => $moved->status,
            'approved_by_name' => $moved->approved_by_name,
            'approval_ref' => $moved->approval_ref,
            'actual_half_hours' => $moved->actual_half_hours,
            'approved_half_hours' => $moved->approved_half_hours,
            'deduct_from' => $moved->deduct_from,
            'approval_document_id' => $moved->approval_document_id,
        ], $moved->contract);
        $this->evaluate($moved);

        return $this->entry($moved);
    }

    public function destroy(Request $request, EnterpriseHoursEntry $entry): JsonResponse
    {
        $request->validate([
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, 'hours:' . $entry->id);

        $contract = $entry->contract;
        $snapshot = EnterpriseAdminView::hoursEntry($entry);
        $this->hours->deleteDraft($entry);
        $this->audit('enterprise.hours.delete', $contract->customer, "Hours entry deleted: {$snapshot['title']}", [
            'entry' => $snapshot,
        ], $contract);

        return response()->json(['ok' => true, 'summary' => $this->hours->summary($contract)]);
    }

    public function export(EnterpriseContract $contract): StreamedResponse
    {
        $customer = $contract->customer;
        $this->audit('enterprise.hours.export', $customer, 'Hours bank exported', [], $contract);
        $timezone = EnterpriseAlerts::timezone();
        $name = Str::slug((string) $customer->slug) . '-hours-' . now()->format('Y-m-d') . '.csv';

        return response()->streamDownload(function () use ($contract, $timezone) {
            $out = fopen('php://output', 'wb');
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, [
                __('enterprise.hours_csv.title'),
                __('enterprise.hours_csv.category'),
                __('enterprise.hours_csv.status'),
                __('enterprise.hours_csv.estimate'),
                __('enterprise.hours_csv.actual'),
                __('enterprise.hours_csv.deduct_from'),
                __('enterprise.hours_csv.approved_by'),
                __('enterprise.hours_csv.approval_ref'),
                __('enterprise.hours_csv.approved_at'),
                __('enterprise.hours_csv.completed_at'),
                __('enterprise.report_doc.columns.approved_hours'),
                __('enterprise.report_doc.columns.approved_rate'),
            ]);

            $date = fn ($value) => $value === null ? '' : CarbonImmutable::instance($value)->setTimezone($timezone)->format('Y-m-d');
            $contract->hoursEntries()->orderBy('id')->chunk(500, function ($entries) use ($out, $date) {
                foreach ($entries as $entry) {
                    /** @var EnterpriseHoursEntry $entry */
                    $approvedRate = $entry->approvedRateAgorot();
                    fputcsv($out, [
                        self::cell((string) $entry->title),
                        __('enterprise.hours_categories.' . $entry->category),
                        __('enterprise.hours_statuses.' . $entry->status),
                        $entry->estimate_half_hours === null ? '' : $entry->estimate_half_hours / 2,
                        $entry->actual_half_hours === null ? '' : $entry->actual_half_hours / 2,
                        __('enterprise.hours_deduct.' . ($entry->usesSupportAllowance() ? 'support' : ($entry->isDeductible() ? $entry->deduct_from : 'none'))),
                        self::cell((string) ($entry->approved_by_name ?? '')),
                        self::cell((string) ($entry->approval_ref ?? '')),
                        $date($entry->approved_at),
                        $date($entry->completed_at),
                        $entry->approvedHours(),
                        $approvedRate === null ? '' : $approvedRate / 100,
                    ]);
                }
            });
            fclose($out);
        }, $name, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** @return array<string, list<mixed>> */
    private function rules(bool $creating): array
    {
        $required = $creating ? 'required' : 'sometimes';

        return [
            'title' => [$required, 'string', 'max:191'],
            'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'category' => [$required, Rule::in(EnterpriseHoursEntry::CATEGORIES)],
            'workspace_id' => ['sometimes', 'nullable', 'integer', 'exists:workspaces,id'],
            'estimate_hours' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:50000'],
            'deduct_from' => ['sometimes', 'nullable', Rule::in(EnterpriseHoursEntry::DEDUCT_FROM)],
            'link' => ['sometimes', 'nullable', 'url', 'max:500'],
        ];
    }

    private function entry(EnterpriseHoursEntry $entry, int $status = 200): JsonResponse
    {
        $entry->loadMissing(['createdBy:id,name,email', 'workspace:id,name']);

        return response()->json([
            'data' => EnterpriseAdminView::hoursEntry($entry),
            'summary' => $this->hours->summary($entry->contract),
        ], $status);
    }

    /** The bank may have crossed 80% or 100%: let the alerts look. */
    private function evaluate(EnterpriseHoursEntry $entry): void
    {
        if ($entry->actual_half_hours !== null) {
            EvaluateEnterpriseAlerts::dispatch((int) $entry->enterprise_contract_id);
        }
    }

    private static function cell(string $value): string
    {
        return $value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true) ? "'" . $value : $value;
    }
}
