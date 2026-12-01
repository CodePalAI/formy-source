<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseReport;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseQuarterlyReports;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

/**
 * A contract's quarterly usage reports: every quarter of its contract years
 * with its report, making a closed quarter's report (again), emailing it, and
 * downloading the PDF or the workbook.
 */
class ReportController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(private readonly EnterpriseQuarterlyReports $reports)
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(EnterpriseContract $contract): JsonResponse
    {
        $existing = $contract->reports()->with('generatedBy')->get()
            ->keyBy(fn (EnterpriseReport $report) => $report->contract_year . ':' . $report->quarter);
        $now = now();

        return response()->json([
            'data' => array_map(function (array $quarter) use ($existing, $now): array {
                $report = $existing->get($quarter['year'] . ':' . $quarter['quarter']);

                return [
                    'year' => $quarter['year'],
                    'quarter' => $quarter['quarter'],
                    'period_start' => $quarter['start']->toIso8601String(),
                    'period_end' => $quarter['end']->toIso8601String(),
                    'closed' => $quarter['end']->lte($now),
                    'report' => $report === null ? null : EnterpriseAdminView::report($report),
                ];
            }, $this->reports->quarters($contract)),
            'recipients' => EnterpriseAlerts::recipients($contract->customer, 'receives_reports'),
        ]);
    }

    public function store(Request $request, EnterpriseContract $contract): JsonResponse
    {
        $data = $request->validate([
            'year' => ['required', 'integer', 'min:1', 'max:100'],
            'quarter' => ['required', 'integer', 'between:1,4'],
        ]);

        $quarter = $this->reports->quarter($contract, (int) $data['year'], (int) $data['quarter']);
        if ($quarter === null) {
            throw ValidationException::withMessages(['quarter' => trans('enterprise.errors.report_quarter_unknown')]);
        }
        if ($quarter['end']->gt(now())) {
            throw ValidationException::withMessages(['quarter' => trans('enterprise.errors.report_quarter_open')]);
        }

        try {
            $report = $this->reports->generate($contract, $quarter['year'], $quarter['quarter'], $request->user());
        } catch (Throwable $exception) {
            report($exception);
            $this->audit('enterprise.report.generate_failed', $contract->customer, "Report Y{$quarter['year']} Q{$quarter['quarter']} failed", [
                'year' => $quarter['year'],
                'quarter' => $quarter['quarter'],
                'status' => EnterpriseReport::STATUS_FAILED,
            ], $contract);

            return response()->json(['message' => trans('enterprise.errors.report_failed')], 500);
        }

        $this->audit('enterprise.report.generate', $contract->customer, "Report Y{$report->contract_year} Q{$report->quarter} generated", [
            'report_id' => $report->id,
            'year' => $report->contract_year,
            'quarter' => $report->quarter,
            'status' => $report->status,
        ], $contract);

        return response()->json(['data' => EnterpriseAdminView::report($report->load('generatedBy'))], 201);
    }

    public function send(Request $request, EnterpriseReport $report): JsonResponse
    {
        $data = $request->validate(['email' => ['nullable', 'email']]);
        if ($report->status !== EnterpriseReport::STATUS_READY) {
            throw ValidationException::withMessages(['report' => trans('enterprise.errors.report_not_ready')]);
        }

        $email = $data['email'] ?? null;
        $sent = $this->reports->send($report, $email === null ? null : [$email]);
        $contract = $report->contract;
        $this->audit('enterprise.report.send', $contract->customer, "Report Y{$report->contract_year} Q{$report->quarter} emailed to {$sent}", array_filter([
            'report_id' => $report->id,
            'recipients' => $sent,
            'email' => $email,
        ], static fn ($value) => $value !== null), $contract);

        return response()->json(['data' => EnterpriseAdminView::report($report->refresh()->load('generatedBy')), 'sent' => $sent]);
    }

    public function download(Request $request, EnterpriseReport $report): StreamedResponse
    {
        $format = $request->validate(['format' => ['nullable', 'string', Rule::in(['pdf', 'xlsx'])]])['format'] ?? 'pdf';
        $file = $this->reports->file($report, $format);
        abort_if($file === null, 404);

        $contract = $report->contract;
        $this->audit('enterprise.report.download', $contract->customer, "Report Y{$report->contract_year} Q{$report->quarter} downloaded ({$format})", [
            'report_id' => $report->id,
            'format' => $format,
        ], $contract);

        return Storage::disk($file['disk'])->download($file['path'], $file['name'], [
            'Content-Type' => $file['mime'],
            'Cache-Control' => 'no-store',
        ]);
    }
}
