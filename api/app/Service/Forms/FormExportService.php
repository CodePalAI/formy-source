<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\ContentDispositionBuilder;
use Carbon\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Vinkla\Hashids\Facades\Hashids;

class FormExportService
{
    public const SYNC_EXPORT_THRESHOLD = 1000;
    public const CACHE_KEY_PREFIX = 'form_export_job';
    public const EXPORT_FILE_PATH = 'exports/temp/';

    public function __construct(private ExternalSubmissionFileLinkPolicy $externalFileLinkPolicy)
    {
    }

    public function fileLinkExpiresAt(Form $form): Carbon
    {
        return $this->externalFileLinkPolicy->expiresAt($form->workspace);
    }

    /**
     * Determine if export should be processed synchronously or asynchronously
     */
    public function shouldExportAsync(Form $form, ?int $submissionCount = null): bool
    {
        $count = $submissionCount ?? $form->submissions()->count();

        return $count > self::SYNC_EXPORT_THRESHOLD;
    }

    /**
     * Format a single submission for export
     */
    public function formatSubmissionForExport(
        Form $form,
        FormSubmission $submission,
        array $displayColumns,
        ?Carbon $fileLinkExpiresAt = null
    ): array {
        $formatter = (new FormSubmissionFormatter($form, $submission->data))
            ->withSubmissionMeta($submission->meta)
            ->outputStringsOnly()
            ->setEmptyForNoValue()
            ->showRemovedFields()
            ->showHiddenFields()
            ->useSignedUrlForFiles($fileLinkExpiresAt ?? $this->fileLinkExpiresAt($form));

        $formattedData = $formatter->getCleanKeyValue();
        $filteredData = ['id' => Hashids::encode($submission->id)];

        foreach ($displayColumns as $column => $value) {
            if ($value === true) {
                // Attribution columns are namespaced (`meta.attribution.*`) and
                // live outside `data`, so they are resolved before the
                // answer-field lookup below — which would otherwise never hit.
                // The header is translated so a Hebrew export reads natively.
                if ($parameter = SubmissionAttribution::parameterFromColumnId($column)) {
                    $header = trans('messages.form_submission.attribution.' . $parameter);
                    $filteredData[$header] = $submission->meta['attribution'][$parameter] ?? '';
                    continue;
                }

                $key = collect($formattedData)->keys()->first(fn ($key) => str_ends_with($key, ' (' . $column . ')'));
                if ($key) {
                    $filteredData[$key] = $formattedData[$key];
                }
            }
        }

        if (isset($displayColumns['created_at']) && $displayColumns['created_at'] === true) {
            $filteredData[trans('messages.form_submission.export_created_at_header')] = $submission->created_at->format('Y-m-d H:i');
        }

        // Add status column when the form shows in-progress responses
        if ($form->showsDraftResponses()) {
            $filteredData[trans('messages.form_submission.export_status_header')] = $submission->status === FormSubmission::STATUS_PARTIAL
                ? trans('messages.form_submission.status_in_progress')
                : trans('messages.form_submission.status_completed');
        }

        return self::escapeSpreadsheetFormulas($filteredData);
    }

    /**
     * Neutralize spreadsheet formula injection (CWE-1236).
     *
     * Export rows carry values typed by anonymous respondents, and the file is
     * opened by the form owner — a different trust domain. Excel and
     * LibreOffice treat a leading `=`, `+`, `-`, `@`, tab or CR as a formula,
     * so a submitted `=cmd|'/c calc.exe'!A1` runs on the owner's workstation,
     * and `=HYPERLINK(...)`/`=WEBSERVICE(...)` quietly exfiltrate other
     * respondents' answers.
     *
     * Prefixing with an apostrophe forces the cell to be read as text. Unlike
     * typing into a cell, that apostrophe stays visible when a CSV is opened,
     * so it is applied only to values that are not already valid numbers —
     * `-5` and `+972501234567` keep rendering as they do today.
     *
     * Applied here because this is the one point both exporters share: the
     * sync `Excel::download` path and the async `ExportFormSubmissionsJob`.
     */
    private static function escapeSpreadsheetFormulas(array $row): array
    {
        $escape = static function ($value) {
            if (!is_string($value)) {
                return $value;
            }

            return SpreadsheetFormulaGuard::escape($value, preserveNumeric: true);
        };

        $escaped = [];
        foreach ($row as $key => $value) {
            $escaped[$escape((string) $key)] = $escape($value);
        }

        return $escaped;
    }

    /**
     * Generate CSV content from rows and upload to storage
     */
    public function generateAndUploadCsvFile(array $rows, string $fileName, ?Carbon $expiresAt = null): string
    {
        if (empty($rows)) {
            throw new \Exception(trans('messages.form_submission.export_empty'));
        }

        // Generate CSV content
        $csvContent = $this->generateCsvContent($rows);

        // Upload to configured storage disk
        $filePath = self::EXPORT_FILE_PATH . $fileName;
        $disk = Storage::disk(config('filesystems.default'));

        $disk->put($filePath, $csvContent, [
            'visibility' => 'private',
            'Content-Type' => 'text/csv',
            'Content-Disposition' => ContentDispositionBuilder::attachment($fileName)
        ]);

        // Generate temporary URL for download (works for all storage types)
        return $disk->temporaryUrl($filePath, $expiresAt ?? now()->addDay());
    }

    /**
     * Generate CSV content from array of rows
     */
    private function generateCsvContent(array $rows): string
    {
        if (empty($rows)) {
            return '';
        }

        $output = fopen('php://temp', 'r+');

        // Hebrew is Formy's default authoring language, and Excel guesses the
        // encoding from the system codepage when a CSV carries no byte order
        // mark. Without this BOM every Hebrew label and answer opens as mojibake.
        fwrite($output, "\xEF\xBB\xBF");

        // Write header row (clean column names)
        $headers = $this->cleanColumnNames(array_keys($rows[0]));
        fputcsv($output, $headers);

        // Write data rows
        foreach ($rows as $row) {
            fputcsv($output, array_values($row));
        }

        rewind($output);
        $csvContent = stream_get_contents($output);
        fclose($output);

        return $csvContent;
    }

    /**
     * Clean column names by removing parenthetical content
     */
    private function cleanColumnNames(array $columnNames): array
    {
        return collect($columnNames)->map(function ($columnName) {
            return preg_replace('/\s\(.*\)/', '', $columnName);
        })->toArray();
    }

    /**
     * Initialize async export job and return job ID
     */
    public function initializeAsyncExport(Form $form, int $userId): string
    {
        $jobId = (string) Str::uuid();
        $cacheKey = $this->getCacheKey($jobId);

        // Initialize cache entry before dispatching job to prevent race condition
        Cache::put($cacheKey, [
            'status' => 'queued',
            'progress' => 0,
            'form_id' => $form->id,
            'user_id' => $userId,
            'created_at' => now()->toISOString(),
            'updated_at' => now()->toISOString(),
            'processed_submissions' => null,
            'total_submissions' => null,
            'file_url' => null,
            'error_message' => null,
            'expires_at' => null,
        ], now()->addHours(2));

        return $jobId;
    }

    /**
     * Generate cache key for export job
     */
    public function getCacheKey(string $jobId): string
    {
        return self::CACHE_KEY_PREFIX . ':' . $jobId;
    }
}
