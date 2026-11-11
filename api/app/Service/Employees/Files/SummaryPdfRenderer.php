<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeSettings;
use App\Service\Employees\CaseSummary;
use App\Service\Employees\EmployeeStorage;
use App\Service\Employees\FileNames;
use App\Services\Messaging\PhoneNumber;
use Throwable;

/**
 * The employee summary as a typeset A4 page: the same array the summary
 * screen shows (CaseSummary), laid out as the route of index-numbered
 * stations with their states, the hire's details, pension and bank.
 */
class SummaryPdfRenderer
{
    private const GLYPHS = [
        EmployeeCaseItem::STATE_APPROVED => '✓',
        EmployeeCaseItem::STATE_SUBMITTED => '•',
        EmployeeCaseItem::STATE_REVIEW => '•',
        EmployeeCaseItem::STATE_REJECTED => '!',
        EmployeeCaseItem::STATE_MISSING => '–',
    ];

    public function __construct(
        private CaseSummary $summaries,
        private PdfHtml $pdf,
        private EmployeeStorage $storage,
    ) {
    }

    public function available(): bool
    {
        return $this->pdf->real();
    }

    /** @throws PdfUnavailable */
    public function render(EmployeeCase $case, bool $withSensitive): string
    {
        if (! $this->pdf->real()) {
            throw new PdfUnavailable();
        }

        return $this->pdf->render('summary', $this->viewData($case, $this->summaries->build($case, $withSensitive)));
    }

    /**
     * The summary PDF kept privately under the case for its signed link,
     * reused while what it shows is unchanged (the same day, the same data).
     *
     * @return array{path: string, filename: string}
     *
     * @throws PdfUnavailable
     */
    public function store(EmployeeCase $case, bool $withSensitive): array
    {
        if (! $this->pdf->real()) {
            throw new PdfUnavailable();
        }

        $summary = $this->summaries->build($case, $withSensitive);
        $key = ($withSensitive ? 'full' : 'basic') . '-' . substr(hash('sha256', (string) json_encode([
            array_diff_key($summary, ['generated_at' => true]),
            now()->toDateString(),
        ])), 0, 24);
        $prefix = $this->storage->casePrefix($case) . '/renders/';
        $path = $prefix . 'summary-' . $key . '.pdf';
        $result = ['path' => $path, 'filename' => FileNames::summary($case)];
        if ($this->storage->exists($path)) {
            return $result;
        }

        $bytes = $this->pdf->render('summary', $this->viewData($case, $summary));
        try {
            foreach ($this->storage->disk()->files(rtrim($prefix, '/')) as $old) {
                if (str_starts_with(basename($old), 'summary-' . ($withSensitive ? 'full' : 'basic') . '-')) {
                    $this->storage->delete($old);
                }
            }
        } catch (Throwable) {
            // A stale render is harmless: the next one has a new name.
        }
        $this->storage->put($path, $bytes);

        return $result;
    }

    /** The summary as the view prints it. Public for tests and the archive. */
    public function viewData(EmployeeCase $case, array $summary): array
    {
        $employee = $summary['employee'] ?? [];
        $facts = array_values(array_filter([
            ['label' => 'תפקיד', 'value' => $employee['role'] ?? null, 'ltr' => false],
            ['label' => 'סוג חוזה', 'value' => $employee['contract_type'] ?? null, 'ltr' => false],
            ['label' => 'שכר לשעה', 'value' => Formats::money($employee['hourly_rate'] ?? null), 'ltr' => false],
            ['label' => 'תחילת עבודה', 'value' => Formats::date($employee['start_date'] ?? null), 'ltr' => false],
            ['label' => 'מקום עבודה', 'value' => $employee['site'] ?? null, 'ltr' => false],
            ['label' => 'טלפון', 'value' => self::phone($employee['phone'] ?? null), 'ltr' => true],
            ['label' => 'דוא״ל', 'value' => $employee['email'] ?? null, 'ltr' => true],
            ...array_map(fn (array $field) => ['label' => $field['label'], 'value' => $field['value'], 'ltr' => false], $summary['extra_fields'] ?? []),
        ], fn (array $fact) => $fact['value'] !== null && $fact['value'] !== ''));

        $pension = [];
        if (is_array($summary['pension'] ?? null)) {
            $p = $summary['pension'];
            $pension = array_values(array_filter([
                ['מצב', trans('employees.item_state.' . ($p['state'] ?? 'missing'))],
                ['בחירה', match ($p['mode'] ?? null) {
                    'existing' => 'קרן קיימת',
                    'choose' => 'בחירת קרן',
                    default => null,
                }],
                ['קרן', $p['fund_name'] ?? null],
                ['מועד הגשה', Formats::date($p['due_date'] ?? null)],
            ], fn ($row) => $row[1] !== null && $row[1] !== ''));
        }

        $bank = [];
        if (is_array($summary['bank'] ?? null)) {
            $bank = array_values(array_filter([
                ['בנק', $summary['bank']['bank'] ?? null],
                ['סניף', $summary['bank']['branch'] ?? null],
                ['חשבון', $summary['bank']['account'] ?? null],
            ], fn ($row) => $row[1] !== null && $row[1] !== ''));
        }

        $contract = $summary['contract'] ?? null;
        $contractLine = $contract === null ? 'אין חוזה בתיק'
            : (($contract['confirmed_at'] ?? null) ? 'אושר בקריאה ב-' . Formats::date($contract['confirmed_at'])
                : trans('employees.item_state.' . ($contract['state'] ?? 'missing')));

        $checklist = array_map(fn (array $row) => [
            'index' => $row['index'],
            'name' => $row['name'],
            'state' => $row['state'],
            'label' => trans('employees.item_state.' . $row['state']),
            'glyph' => self::GLYPHS[$row['state']] ?? '',
            'required' => (bool) ($row['required'] ?? true),
            'submitted' => Formats::date($row['submitted_at'] ?? null),
            'reviewed' => ($row['reviewed_at'] ?? null)
                ? trim(Formats::date($row['reviewed_at']) . (($row['reviewer'] ?? null) ? ' · ' . $row['reviewer'] : ''))
                : null,
        ], $summary['checklist'] ?? []);

        $required = array_filter($summary['checklist'] ?? [], fn ($row) => (bool) ($row['required'] ?? true));
        $done = array_filter($required, fn ($row) => in_array($row['state'], [EmployeeCaseItem::STATE_APPROVED, EmployeeCaseItem::STATE_SUBMITTED], true));

        return [
            'orgName' => (string) ($summary['org']['name'] ?? ''),
            'logo' => $this->logo($case),
            'employee' => [
                'full_name' => (string) ($employee['full_name'] ?? ''),
                'id_number' => $employee['id_number'] ?? null,
            ],
            'status' => (string) ($summary['status'] ?? ''),
            'statusLabel' => trans('employees.status.' . ($summary['status'] ?? 'draft')),
            'progress' => ['done' => count($done), 'total' => count($required)],
            'facts' => $facts,
            'pension' => $pension,
            'showBank' => array_key_exists('bank', $summary),
            'bank' => $bank,
            'contractLine' => $contractLine,
            'checklist' => $checklist,
            'generated' => Formats::dateTime($summary['generated_at'] ?? now()),
        ];
    }

    private function logo(EmployeeCase $case): ?string
    {
        $path = EmployeeSettings::query()->where('workspace_id', $case->workspace_id)->value('logo_path');
        if (! is_string($path) || ! $this->storage->exists($path)) {
            return null;
        }

        try {
            $bytes = $this->storage->get($path);
            $info = PageImages::dimensions($bytes);
            $mime = $info === null ? null : (@getimagesizefromstring($bytes)['mime'] ?? null);

            return $mime !== null && in_array($mime, ['image/png', 'image/jpeg', 'image/webp'], true) ? PdfHtml::dataUri($bytes, $mime) : null;
        } catch (Throwable) {
            return null;
        }
    }

    /** An Israeli number as people write it (054-612-3456); anything else as stored. */
    private static function phone(?string $e164): ?string
    {
        if ($e164 === null || $e164 === '') {
            return null;
        }
        $parsed = PhoneNumber::parse($e164, 'IL');

        return $parsed !== null && $parsed->region === 'IL' ? $parsed->national : $e164;
    }
}
