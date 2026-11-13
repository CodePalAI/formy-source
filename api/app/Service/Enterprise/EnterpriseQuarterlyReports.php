<?php

namespace App\Service\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController;
use App\Mail\Enterprise\EnterpriseNoticeMail;
use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseReport;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Services\Pdf\PdfDriver;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Traits\Localizable;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Throwable;

/**
 * The quarterly usage report the quote promises: for each quarter of a
 * contract year, AI requests by month, user, workspace and operation, the
 * packs added and what is left, SMS/WhatsApp messages, the hours bank item by
 * item, Studio activity and public responses. Kept as a Hebrew PDF and an
 * Excel workbook, emailed to the customer's report recipients, and
 * downloadable by staff and the customer's admins.
 *
 * Every number is read from the contract's own records (the usage ledger,
 * grants, hours entries, the audit log, submissions) for the quarter's dates.
 */
final class EnterpriseQuarterlyReports
{
    use Localizable;

    /** Studio activity columns, each the audit actions it counts. */
    public const STUDIO_COLUMNS = [
        'uploads' => [StudioAudit::UPLOADED],
        'downloads' => [StudioAudit::DOWNLOADED, StudioAudit::EXPORTED],
        'questions' => [StudioAudit::CHAT_ASKED],
        'runs' => [StudioAudit::RUN_CREATED],
        'approvals' => [StudioAudit::RUN_APPROVED, StudioAudit::ITEM_APPROVED],
        'imports' => [StudioAudit::IMPORTED_AS_FORM],
    ];

    private const LOCALE = 'he';

    private const MIMES = [
        'pdf' => 'application/pdf',
        'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ];

    public function __construct(private PdfDriver $pdf)
    {
    }

    /**
     * The contract's quarters, in order: each contract year cut into three-
     * month quarters, the last one ending with the year.
     *
     * @return list<array{year: int, quarter: int, start: CarbonImmutable, end: CarbonImmutable, year_start: CarbonImmutable}>
     */
    public function quarters(EnterpriseContract $contract): array
    {
        if ($contract->starts_at === null || $contract->ends_at === null) {
            return [];
        }

        $quarters = [];
        foreach ($contract->periods() as $index => [$yearStart, $yearEnd]) {
            for ($quarter = 1; $quarter <= 4; $quarter++) {
                $start = $yearStart->addMonthsNoOverflow(3 * ($quarter - 1));
                if ($start->gte($yearEnd)) {
                    break;
                }
                $end = $quarter === 4 ? $yearEnd : $yearStart->addMonthsNoOverflow(3 * $quarter);
                $quarters[] = [
                    'year' => $index + 1,
                    'quarter' => $quarter,
                    'start' => $start,
                    'end' => $end->gt($yearEnd) ? $yearEnd : $end,
                    'year_start' => $yearStart,
                ];
            }
        }

        return $quarters;
    }

    /** @return array{year: int, quarter: int, start: CarbonImmutable, end: CarbonImmutable, year_start: CarbonImmutable}|null */
    public function quarter(EnterpriseContract $contract, int $year, int $quarter): ?array
    {
        foreach ($this->quarters($contract) as $candidate) {
            if ($candidate['year'] === $year && $candidate['quarter'] === $quarter) {
                return $candidate;
            }
        }

        return null;
    }

    /**
     * Quarters that have closed by `$at` and have no ready report yet.
     *
     * @return list<array{year: int, quarter: int, start: CarbonImmutable, end: CarbonImmutable, year_start: CarbonImmutable}>
     */
    public function due(EnterpriseContract $contract, ?CarbonInterface $at = null): array
    {
        if ($contract->status !== EnterpriseContract::STATUS_ACTIVE) {
            return [];
        }

        $at = CarbonImmutable::instance($at ?? now());
        $ready = EnterpriseReport::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('status', EnterpriseReport::STATUS_READY)
            ->get(['contract_year', 'quarter'])
            ->map(fn (EnterpriseReport $report) => $report->contract_year . ':' . $report->quarter)
            ->all();

        return array_values(array_filter(
            $this->quarters($contract),
            fn (array $quarter) => $quarter['end']->lte($at) && ! in_array($quarter['year'] . ':' . $quarter['quarter'], $ready, true),
        ));
    }

    /**
     * Build (or build again) one quarter's report: the PDF and the workbook,
     * stored, and the row marked ready. A PDF that cannot be rendered leaves
     * the workbook, which has every figure, and its reason on the row; any
     * other failure marks the row failed with its reason and is thrown on.
     */
    public function generate(EnterpriseContract $contract, int $year, int $quarter, ?User $by = null): EnterpriseReport
    {
        $period = $this->quarter($contract, $year, $quarter);
        if ($period === null) {
            throw new \InvalidArgumentException("Contract {$contract->id} has no quarter {$quarter} in year {$year}.");
        }

        $report = EnterpriseReport::query()->firstOrCreate(
            ['enterprise_contract_id' => $contract->id, 'period_start' => $period['start'], 'period_end' => $period['end']],
            ['contract_year' => $year, 'quarter' => $quarter, 'status' => EnterpriseReport::STATUS_PENDING],
        );

        try {
            $data = $this->data($contract, $period);
            $disk = ContractController::disk();
            $base = sprintf('enterprise/%d/reports/contract-%d-y%d-q%d', $contract->enterprise_customer_id, $contract->id, $year, $quarter);

            Storage::disk($disk)->put($base . '.xlsx', $this->workbook($data));

            $pdfError = null;
            try {
                Storage::disk($disk)->put($base . '.pdf', $this->pdf->htmlToPdf($this->html($data)));
            } catch (Throwable $exception) {
                report($exception);
                $pdfError = 'PDF: ' . mb_substr($exception->getMessage(), 0, 990);
                Storage::disk($disk)->delete($base . '.pdf');
            }

            $report->forceFill([
                'contract_year' => $year,
                'quarter' => $quarter,
                'status' => EnterpriseReport::STATUS_READY,
                'disk' => $disk,
                'pdf_path' => $pdfError === null ? $base . '.pdf' : null,
                'xlsx_path' => $base . '.xlsx',
                'summary' => $data['summary'],
                'generated_at' => now(),
                'generated_by_id' => $by?->id,
                'error' => $pdfError,
            ])->save();
        } catch (Throwable $exception) {
            $report->forceFill([
                'status' => EnterpriseReport::STATUS_FAILED,
                'error' => mb_substr($exception->getMessage(), 0, 1000),
            ])->save();

            throw $exception;
        }

        return $report->refresh();
    }

    /**
     * Email a ready report, with both files, to the customer's report
     * recipients (or the addresses given). Returns how many it went to.
     *
     * @param  list<string>|null  $recipients
     */
    public function send(EnterpriseReport $report, ?array $recipients = null): int
    {
        if ($report->status !== EnterpriseReport::STATUS_READY) {
            return 0;
        }

        $contract = $report->contract ?? throw new \RuntimeException('The report has no contract.');
        $contract->loadMissing('customer');
        $customer = $contract->customer;
        $toCustomer = $recipients === null;
        $recipients ??= EnterpriseAlerts::recipients($customer, 'receives_reports');
        if ($recipients === []) {
            return 0;
        }

        $period = $this->periodLabel($report->period_start, $report->period_end);
        $mail = $this->withLocale(self::LOCALE, fn () => new EnterpriseNoticeMail(
            trans('enterprise.mail.report.subject', ['customer' => $customer->name, 'period' => $period]),
            [trans('enterprise.mail.report.line', ['customer' => $customer->name, 'period' => $period])],
            files: $this->files($report),
        ))->locale(self::LOCALE);

        $sent = 0;
        foreach ($recipients as $email) {
            try {
                Mail::to($email)->send(clone $mail);
                $sent++;
            } catch (Throwable $exception) {
                Log::warning('Enterprise report email failed', [
                    'enterprise_report_id' => $report->id,
                    'exception_class' => $exception::class,
                ]);
            }
        }

        // A copy to someone else (staff checking it) does not count as sent,
        // so the customer still gets it.
        if ($sent > 0 && $toCustomer) {
            $report->forceFill(['sent_at' => now(), 'sent_count' => (int) $report->sent_count + $sent])->save();
        }

        return $sent;
    }

    /**
     * Generate every quarter that has closed and has no report, then email
     * each unsent report whose quarter closed recently. Older quarters are
     * generated without an email, so a late run never floods the customer,
     * and an email that failed is tried again the next day.
     *
     * @return array{generated: int, sent: int, failed: int}
     */
    public function runDue(?CarbonInterface $at = null): array
    {
        $at = CarbonImmutable::instance($at ?? now());
        $window = max(0, (int) config('enterprise.report_send_window_days', 14));
        $totals = ['generated' => 0, 'sent' => 0, 'failed' => 0];

        EnterpriseContract::query()
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->with('customer')
            ->chunkById(50, function ($contracts) use ($at, $window, &$totals): void {
                foreach ($contracts as $contract) {
                    foreach ($this->due($contract, $at) as $quarter) {
                        try {
                            $this->generate($contract, $quarter['year'], $quarter['quarter']);
                            $totals['generated']++;
                        } catch (Throwable $exception) {
                            report($exception);
                            $totals['failed']++;
                        }
                    }

                    $unsent = EnterpriseReport::query()
                        ->where('enterprise_contract_id', $contract->id)
                        ->where('status', EnterpriseReport::STATUS_READY)
                        ->whereNull('sent_at')
                        ->where('period_end', '<=', $at)
                        ->where('period_end', '>=', $at->subDays($window))
                        ->get();
                    foreach ($unsent as $report) {
                        $report->setRelation('contract', $contract);
                        $totals['sent'] += $this->send($report) > 0 ? 1 : 0;
                    }
                }
            });

        return $totals;
    }

    /** @return list<array{disk: string, path: string, name: string, mime: string}> */
    public function files(EnterpriseReport $report): array
    {
        return array_values(array_filter(array_map(
            fn (string $format) => $this->file($report, $format),
            array_keys(self::MIMES),
        )));
    }

    /** @return array{disk: string, path: string, name: string, mime: string}|null */
    public function file(EnterpriseReport $report, string $format): ?array
    {
        $mime = self::MIMES[$format] ?? null;
        $path = $mime === null ? null : $report->{$format . '_path'};
        if (! $report->disk || ! $path || ! Storage::disk($report->disk)->exists($path)) {
            return null;
        }

        return ['disk' => (string) $report->disk, 'path' => (string) $path, 'name' => $this->filename($report, $format), 'mime' => $mime];
    }

    public function filename(EnterpriseReport $report, string $format): string
    {
        // The quarter's start date keeps a renewed contract's Q1 apart from
        // the first one's.
        return sprintf(
            'formy-usage-report-%s-y%d-q%d.%s',
            $report->period_start?->utc()->format('Y-m-d') ?? 'undated',
            (int) $report->contract_year,
            (int) $report->quarter,
            $format,
        );
    }

    /**
     * Everything the report shows, read for the quarter's dates.
     *
     * @param  array{year: int, quarter: int, start: CarbonImmutable, end: CarbonImmutable, year_start: CarbonImmutable}  $period
     * @return array<string, mixed>
     */
    public function data(EnterpriseContract $contract, array $period): array
    {
        $contract->loadMissing('customer');
        $customer = $contract->customer;
        ['start' => $start, 'end' => $end, 'year_start' => $yearStart] = $period;
        $workspaceIds = $this->workspaceIds((int) $contract->enterprise_customer_id, $start, $end);
        $workspaceNames = Workspace::query()->whereIn('id', $workspaceIds)->pluck('name', 'id')->all();

        $ai = $this->pool($contract, EnterpriseContract::METRIC_AI, $start, $end, $yearStart);
        $messages = $this->pool($contract, EnterpriseContract::METRIC_MESSAGES, $start, $end, $yearStart);
        $hours = $this->hours($contract, $start, $end);
        $studio = $this->studio($workspaceIds, $workspaceNames, $start, $end);
        $responses = $this->responses($workspaceIds, $start, $end, $contract->quota('responses_per_month'));

        return [
            'customer' => $customer?->name,
            'quote_number' => $contract->quote_number,
            'payment_terms' => in_array($contract->payment_terms, ['eom_30', 'net_30'], true)
                ? trans('enterprise.payment_terms.' . $contract->payment_terms, [], self::LOCALE)
                : (string) $contract->payment_terms,
            'year' => $period['year'],
            'quarter' => $period['quarter'],
            'period' => $this->periodLabel($start, $end),
            'term' => $this->periodLabel($contract->starts_at, $contract->ends_at),
            'generated_at' => $this->day(now()),
            'workspaces' => count($workspaceIds),
            'weights' => [
                'chat' => $contract->weight('studio_chat'),
                'new_form' => $contract->weight('studio_generate_first'),
                'document' => $contract->weight('document_base'),
                'pages' => $contract->weight('document_included_pages'),
                'extra' => $contract->weight('document_extra_page'),
            ],
            'ai' => $ai,
            'messages' => $messages,
            'hours' => $hours,
            'studio' => $studio,
            'responses' => $responses,
            'summary' => [
                'ai_used' => $ai['used_quarter'] ?? null,
                'ai_used_year' => $ai['used_year'] ?? null,
                'ai_limit' => $ai['limit'] ?? null,
                'messages_used' => $messages['used_quarter'] ?? null,
                'messages_used_year' => $messages['used_year'] ?? null,
                'messages_limit' => $messages['limit'] ?? null,
                'hours_used' => $hours['used_hours'],
                'hours_bank' => $hours['bank_hours'],
                'support_used' => $hours['support_used_hours'],
                'support_bank' => $hours['support_hours'],
                'responses' => array_sum(array_column($responses['months'], 'count')),
                'studio_questions' => $studio['totals']['questions'],
                'studio_runs' => $studio['totals']['runs'],
            ],
        ];
    }

    /**
     * One pooled metric for the quarter: what was used in it and in the year
     * so far, what the year allows by the quarter's end, and the splits.
     *
     * @return array<string, mixed>|null
     */
    private function pool(EnterpriseContract $contract, string $metric, CarbonImmutable $start, CarbonImmutable $end, CarbonImmutable $yearStart): ?array
    {
        $base = $contract->quota($metric);
        if ($base === null) {
            return null;
        }

        $grants = EnterpriseQuotaGrant::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric)
            ->where('period_start', $yearStart)
            ->where('created_at', '<', $end)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();
        $limit = max(0, $base + (int) $grants->sum('units'));

        $charged = fn () => EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric)
            ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED);
        $usedYear = (int) $charged()->where('created_at', '>=', $yearStart)->where('created_at', '<', $end)->sum('units');
        $rows = $charged()->where('created_at', '>=', $start)->where('created_at', '<', $end)
            ->get(['created_at', 'units', 'user_id', 'workspace_id', 'operation', 'meta']);

        $users = User::query()->whereIn('id', $rows->pluck('user_id')->filter()->unique())->get(['id', 'name', 'email'])->keyBy('id');
        $workspaces = Workspace::query()->whereIn('id', $rows->pluck('workspace_id')->filter()->unique())->pluck('name', 'id');
        $unattributed = trans('enterprise.labels.unattributed', [], self::LOCALE);

        $group = function (callable $key, callable $label) use ($rows): array {
            $buckets = [];
            foreach ($rows as $row) {
                $bucket = (string) $key($row);
                $buckets[$bucket] ??= ['key' => $bucket, 'label' => $label($row), 'units' => 0, 'count' => 0];
                $buckets[$bucket]['units'] += (int) $row->units;
                $buckets[$bucket]['count']++;
            }

            return array_values($buckets);
        };
        $byUnits = static function (array $buckets): array {
            usort($buckets, static fn (array $a, array $b) => [$b['units'], $a['label']] <=> [$a['units'], $b['label']]);

            return $buckets;
        };

        // Months follow the contract's dates, like the quarter itself, so they
        // add up to the quarter with no sliver of the next month.
        $months = $group(
            fn ($row) => CarbonImmutable::instance($row->created_at)->utc()->format('Y-m'),
            fn ($row) => CarbonImmutable::instance($row->created_at)->utc()->format('m/Y'),
        );
        usort($months, static fn (array $a, array $b) => strcmp($a['key'], $b['key']));

        return [
            'base' => $base,
            'limit' => $limit,
            'used_quarter' => (int) $rows->sum('units'),
            'used_year' => $usedYear,
            'remaining' => max(0, $limit - $usedYear),
            'percent' => $limit > 0 ? (int) floor($usedYear * 100 / $limit) : null,
            'by_month' => $months,
            'by_user' => $byUnits($group(
                fn ($row) => $row->user_id ?? 0,
                function ($row) use ($users, $unattributed) {
                    $user = $row->user_id ? $users->get($row->user_id) : null;

                    return $user ? trim(($user->name ?: '') . ' <' . $user->email . '>') : $unattributed;
                },
            )),
            'by_workspace' => $byUnits($group(
                fn ($row) => $row->workspace_id ?? 0,
                fn ($row) => $row->workspace_id ? (string) ($workspaces[$row->workspace_id] ?? '#' . $row->workspace_id) : $unattributed,
            )),
            'by_operation' => $byUnits($group(
                fn ($row) => $row->operation ?? '',
                fn ($row) => $this->operationLabel((string) $row->operation),
            )),
            'by_channel' => $metric === EnterpriseContract::METRIC_MESSAGES ? $byUnits($group(
                fn ($row) => (string) ($row->meta['channel'] ?? ''),
                fn ($row) => $this->channelLabel((string) ($row->meta['channel'] ?? '')),
            )) : [],
            'grants' => $grants->filter(fn (EnterpriseQuotaGrant $grant) => $grant->created_at->gte($start))
                ->map(fn (EnterpriseQuotaGrant $grant) => [
                    'date' => $this->day($grant->created_at),
                    'kind' => trans('enterprise.report_doc.grant_kinds.' . $grant->kind, [], self::LOCALE),
                    'units' => (int) $grant->units,
                    'price' => $grant->price_agorot === null ? null : self::money((int) $grant->price_agorot),
                    'invoice_ref' => $grant->invoice_ref,
                    'reason' => $grant->reason,
                ])->values()->all(),
        ];
    }

    /**
     * The hours bank as at the quarter's end, and its entries item by item:
     * every one still open at the quarter's end or finished during it, each
     * where it stood when the quarter ended.
     *
     * @return array<string, mixed>
     */
    private function hours(EnterpriseContract $contract, CarbonImmutable $start, CarbonImmutable $end): array
    {
        $hours = app(EnterpriseHoursBank::class);
        $entries = EnterpriseHoursEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('created_at', '<', $end)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get()
            ->map(fn (EnterpriseHoursEntry $entry) => $hours->at($entry, $end));
        $summary = $hours->summarize($contract, $entries);

        $items = $entries
            ->filter(fn (EnterpriseHoursEntry $entry) => $entry->status !== EnterpriseHoursEntry::STATUS_CANCELLED
                && ($entry->completed_at === null || $entry->completed_at->gte($start)))
            ->map(function (EnterpriseHoursEntry $entry) {
                $status = $entry->status;
                $approved = $status !== EnterpriseHoursEntry::STATUS_ESTIMATE && $entry->approved_at !== null;
                $done = $status === EnterpriseHoursEntry::STATUS_DONE;
                $approvedRate = $entry->approvedRateAgorot();

                return [
                    'title' => $entry->title,
                    'category' => trans('enterprise.hours_categories.' . $entry->category, [], self::LOCALE),
                    'status' => trans('enterprise.hours_statuses.' . $status, [], self::LOCALE),
                    'estimate' => $entry->estimateHours(),
                    'actual' => $entry->actualHours(),
                    'approved_hours' => $entry->approvedHours(),
                    'approved_rate' => $approvedRate === null ? null : $approvedRate / 100,
                    'deducted' => $entry->usesSupportAllowance() ? trans('enterprise.hours_deduct.support', [], self::LOCALE) : ($entry->isDeductible()
                        ? trans('enterprise.hours_deduct.' . $entry->deduct_from, [], self::LOCALE)
                        : trans('enterprise.hours_deduct.none', [], self::LOCALE)),
                    'approved' => $approved ? implode(' · ', array_filter([
                        $this->day($entry->approved_at),
                        $entry->approved_by_name,
                        $entry->approval_ref,
                    ])) : '',
                    'completed' => $done ? $this->day($entry->completed_at) : null,
                ];
            })
            ->values()
            ->all();

        return $summary + [
            'overage' => $summary['overage_hours'] > 0 ? self::money($summary['overage_agorot']) : null,
            'items' => $items,
        ];
    }

    /**
     * Studio activity per workspace, counted from the audit log.
     *
     * @param  list<int>  $workspaceIds
     * @param  array<int, string>  $names
     * @return array{rows: list<array<string, mixed>>, totals: array<string, int>}
     */
    private function studio(array $workspaceIds, array $names, CarbonImmutable $start, CarbonImmutable $end): array
    {
        $columns = array_keys(self::STUDIO_COLUMNS);
        $totals = array_fill_keys($columns, 0);
        if ($workspaceIds === []) {
            return ['rows' => [], 'totals' => $totals];
        }

        $column = [];
        foreach (self::STUDIO_COLUMNS as $name => $actions) {
            foreach ($actions as $action) {
                $column[$action] = $name;
            }
        }

        $counts = AdminAuditLog::query()
            ->whereIn('workspace_id', $workspaceIds)
            ->whereIn('action', array_keys($column))
            ->where('created_at', '>=', $start)
            ->where('created_at', '<', $end)
            ->groupBy('workspace_id', 'action')
            ->selectRaw('workspace_id, action, count(*) as aggregate')
            ->get();

        $rows = [];
        foreach ($counts as $count) {
            $id = (int) $count->workspace_id;
            $rows[$id] ??= ['workspace' => (string) ($names[$id] ?? '#' . $id)] + array_fill_keys($columns, 0);
            $rows[$id][$column[$count->action]] += (int) $count->aggregate;
            $totals[$column[$count->action]] += (int) $count->aggregate;
        }

        $rows = array_values($rows);
        usort($rows, static fn (array $a, array $b) => strcmp($a['workspace'], $b['workspace']));

        return ['rows' => $rows, 'totals' => $totals];
    }

    /**
     * Public responses per local calendar month, as the responses watch counts
     * them, the months cut to the quarter's dates at local midnight.
     *
     * @param  list<int>  $workspaceIds
     * @return array{threshold: ?int, months: list<array{month: string, count: int, over: bool}>}
     */
    private function responses(array $workspaceIds, CarbonImmutable $start, CarbonImmutable $end, ?int $threshold): array
    {
        $zone = EnterpriseAlerts::timezone();
        $from = CarbonImmutable::createFromFormat('!Y-m-d', $start->utc()->format('Y-m-d'), $zone);
        $until = CarbonImmutable::createFromFormat('!Y-m-d', $end->utc()->format('Y-m-d'), $zone);
        $months = [];
        for ($cursor = $from->startOfMonth(); $cursor->lt($until); $cursor = $cursor->addMonthNoOverflow()) {
            $next = $cursor->addMonthNoOverflow();
            $windowStart = $cursor->lt($from) ? $from : $cursor;
            $windowEnd = $next->gt($until) ? $until : $next;
            $count = $workspaceIds === [] ? 0 : FormSubmission::query()
                ->whereIn('form_id', Form::query()->withTrashed()->whereIn('workspace_id', $workspaceIds)->select('id'))
                ->where('created_at', '>=', $windowStart->utc())
                ->where('created_at', '<', $windowEnd->utc())
                ->count();
            $months[] = ['month' => $cursor->format('m/Y'), 'count' => $count, 'over' => $threshold !== null && $count > $threshold];
        }

        return ['threshold' => $threshold, 'months' => $months];
    }

    /**
     * The customer's workspaces linked at any time during the quarter.
     *
     * @return list<int>
     */
    private function workspaceIds(int $customerId, CarbonImmutable $start, CarbonImmutable $end): array
    {
        return EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $customerId)
            ->where('linked_at', '<', $end)
            ->where(fn ($query) => $query->whereNull('unlinked_at')->orWhere('unlinked_at', '>=', $start))
            ->pluck('workspace_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /** @param array<string, mixed> $data */
    private function html(array $data): string
    {
        return $this->withLocale(self::LOCALE, fn () => view('enterprise.quarterly-report', [
            'data' => $data,
            'studioColumns' => array_keys(self::STUDIO_COLUMNS),
        ])->render());
    }

    /** @param array<string, mixed> $data */
    private function workbook(array $data): string
    {
        return $this->withLocale(self::LOCALE, function () use ($data): string {
            $book = new Spreadsheet();
            $book->removeSheetByIndex(0);
            $t = static fn (string $key) => trans('enterprise.report_doc.' . $key);

            $this->sheet($book, $t('sheets.summary'), [$t('columns.item'), $t('columns.value')], [
                [$t('customer'), $data['customer']],
                [$t('quote'), $data['quote_number']],
                [$t('term'), $data['term']],
                [$t('period'), $data['period']],
                [$t('ai_used_quarter'), $data['ai']['used_quarter'] ?? null],
                [$t('ai_used_year'), $data['ai']['used_year'] ?? null],
                [$t('ai_limit'), $data['ai']['limit'] ?? null],
                [$t('ai_remaining'), $data['ai']['remaining'] ?? null],
                [$t('messages_used_quarter'), $data['messages']['used_quarter'] ?? null],
                [$t('messages_used_year'), $data['messages']['used_year'] ?? null],
                [$t('messages_limit'), $data['messages']['limit'] ?? null],
                [$t('hours_used'), $data['hours']['used_hours']],
                [$t('hours_bank'), $data['hours']['bank_hours']],
                [$t('hours_overage'), $data['hours']['overage_hours']],
                [$t('support_bank'), $data['hours']['support_hours']],
                [$t('support_used'), $data['hours']['support_used_hours']],
                [$t('support_remaining'), $data['hours']['support_remaining_hours']],
                [$t('support_committed'), $data['hours']['support_committed_hours']],
                [$t('hours_free'), $data['hours']['free_hours']],
                [$t('generated_at'), $data['generated_at']],
                [$t('payment_terms'), $data['payment_terms']],
            ]);

            foreach (['by_month' => 'ai_by_month', 'by_user' => 'ai_by_user', 'by_workspace' => 'ai_by_workspace', 'by_operation' => 'ai_by_operation'] as $key => $sheet) {
                $this->sheet(
                    $book,
                    $t('sheets.' . $sheet),
                    [$t('columns.' . $key), $t('columns.units'), $t('columns.count')],
                    array_map(static fn (array $row) => [$row['label'], $row['units'], $row['count']], $data['ai'][$key] ?? [])
                );
            }
            $this->sheet(
                $book,
                $t('sheets.grants'),
                [$t('columns.date'), $t('columns.kind'), $t('columns.units'), $t('columns.price'), $t('columns.invoice_ref'), $t('columns.reason')],
                array_map(static fn (array $row) => [$row['date'], $row['kind'], $row['units'], $row['price'], $row['invoice_ref'], $row['reason']], $data['ai']['grants'] ?? [])
            );
            $this->sheet(
                $book,
                $t('sheets.messages'),
                [$t('columns.by_channel'), $t('columns.units'), $t('columns.count')],
                array_map(static fn (array $row) => [$row['label'], $row['units'], $row['count']], $data['messages']['by_channel'] ?? [])
            );
            $this->sheet(
                $book,
                $t('sheets.hours'),
                [$t('columns.title'), $t('columns.category'), $t('columns.status'), $t('columns.estimate'), $t('columns.actual'), $t('columns.deducted'), $t('columns.approved'), $t('columns.completed'), $t('columns.approved_hours'), $t('columns.approved_rate')],
                array_map(static fn (array $row) => [$row['title'], $row['category'], $row['status'], $row['estimate'], $row['actual'], $row['deducted'], $row['approved'], $row['completed'], $row['approved_hours'], $row['approved_rate']], $data['hours']['items'])
            );
            $this->sheet(
                $book,
                $t('hours_categories'),
                [$t('columns.category'), $t('support_used'), $t('hours_used'), $t('hours_overage'), $t('hours_free')],
                collect($data['hours']['by_category'])->map(fn (array $row, string $category) => [
                    trans('enterprise.hours_categories.' . $category), $row['included_hours'], $row['bank_hours'], $row['overage_hours'], $row['free_hours'],
                ])->values()->all()
            );
            $this->sheet(
                $book,
                $t('sheets.studio'),
                array_merge([$t('columns.by_workspace')], array_map(static fn (string $column) => $t('studio.' . $column), array_keys(self::STUDIO_COLUMNS))),
                array_map(static fn (array $row) => array_values($row), $data['studio']['rows'])
            );
            $this->sheet(
                $book,
                $t('sheets.responses'),
                [$t('columns.by_month'), $t('columns.count')],
                array_map(static fn (array $row) => [$row['month'], $row['count']], $data['responses']['months'])
            );

            $book->setActiveSheetIndex(0);
            $stream = fopen('php://temp', 'r+');
            (new Xlsx($book))->save($stream);
            rewind($stream);
            $bytes = (string) stream_get_contents($stream);
            fclose($stream);

            return $bytes;
        });
    }

    /**
     * @param  list<string>  $headers
     * @param  list<list<mixed>>  $rows
     */
    private function sheet(Spreadsheet $book, string $title, array $headers, array $rows): void
    {
        $sheet = $book->createSheet();
        $sheet->setTitle(mb_substr(str_replace(['*', ':', '/', '\\', '?', '[', ']'], ' ', $title), 0, 31));
        $sheet->setRightToLeft(true);

        foreach (array_merge([$headers], $rows) as $r => $row) {
            foreach (array_values($row) as $c => $value) {
                $cell = $sheet->getCell([$c + 1, $r + 1]);
                if (is_int($value) || is_float($value)) {
                    $cell->setValueExplicit($value, DataType::TYPE_NUMERIC);
                } elseif ($value !== null) {
                    // Text, never a formula: a title or a reason cannot run.
                    $cell->setValueExplicit((string) $value, DataType::TYPE_STRING);
                }
            }
        }

        $sheet->getStyle([1, 1, max(1, count($headers)), 1])->getFont()->setBold(true);
        foreach (range(1, max(1, count($headers))) as $c) {
            $sheet->getColumnDimensionByColumn($c)->setAutoSize(true);
        }
    }

    private function operationLabel(string $operation): string
    {
        $key = 'enterprise.operations.' . $operation;
        $label = trans($key, [], self::LOCALE);

        return $label === $key ? $operation : $label;
    }

    private function channelLabel(string $channel): string
    {
        $key = 'enterprise.report_doc.channels.' . ($channel === '' ? 'unknown' : $channel);
        $label = trans($key, [], self::LOCALE);

        return $label === $key ? $channel : $label;
    }

    private function periodLabel(?CarbonInterface $start, ?CarbonInterface $end): string
    {
        if ($start === null || $end === null) {
            return '';
        }

        // Contract dates are UTC midnights, so they are read in UTC; in Israel
        // time the exclusive end would show the next day. The last day shown
        // is the one before the end.
        return CarbonImmutable::instance($start)->utc()->format('d/m/Y')
            . ' – ' . CarbonImmutable::instance($end)->utc()->subSecond()->format('d/m/Y');
    }

    private function day(CarbonInterface $at): string
    {
        return CarbonImmutable::instance($at)->setTimezone(EnterpriseAlerts::timezone())->format('d/m/Y');
    }

    private static function money(int $agorot): string
    {
        return '₪' . number_format($agorot / 100, $agorot % 100 === 0 ? 0 : 2);
    }
}
