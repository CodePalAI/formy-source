<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Payments\PaymentBlock;
use App\Service\Payments\PaymentFacts;
use Carbon\Carbon;
use Illuminate\Cache\FileStore;
use Illuminate\Cache\Repository;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Support\Facades\File;
use Illuminate\Validation\ValidationException;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Settings;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use RuntimeException;
use Vinkla\Hashids\Facades\Hashids;

class SubmissionExportWriter
{
    public const MAX_XLSX_CELLS = 250000;
    public const MAX_XLSX_TEXT_BYTES = 33554432;
    public const PROGRESS_INTERVAL_SECONDS = 5;

    public const FORMATS = [
        'csv' => ['csv', 'text/csv; charset=UTF-8'],
        'xlsx' => ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        'json' => ['json', 'application/json; charset=UTF-8'],
        'pdf_zip' => ['zip', 'application/zip'],
        'attachments_zip' => ['zip', 'application/zip'],
    ];

    public function __construct(
        private FormExportService $exportService,
        private SubmissionArchiveWriter $archives,
        private SubmissionExportWorkDirectory $workDirectories
    ) {
    }

    /**
     * The caller owns the returned directory and must remove it after delivery.
     * Files and spreadsheet cell data live on disk, never in an all-rows array.
     *
     * @param  array<string, mixed>  $renderContext  More about this export (e.g. its pass), for reports about its PDF renders.
     */
    public function write(Form $form, array $columns, array $ids, string $format, ?string $search = null, string $status = 'all', ?callable $progress = null, ?string $jobId = null, ?string $itemGroupId = null, string $pdfNames = SubmissionArchiveWriter::PDF_NAMES_REFERENCE, string $paymentStatus = 'all', array $renderContext = []): array
    {
        $itemGroup = $this->itemGroup($form, $format, $itemGroupId);
        $query = SubmissionExportQuery::forForm($form, $ids, $search, $status, $paymentStatus);
        $maximumSubmissionId = (clone $query)->reorder()->max('id');
        $query->where('id', '<=', $maximumSubmissionId ?? 0);
        if ($ids !== [] && $form->submissions()->whereIn('id', $ids)->count() !== count(array_unique($ids))) {
            throw new RuntimeException(trans('messages.form_submission.export_scope_changed'));
        }

        $fields = $this->fields($form, $columns, $format, $itemGroupId);
        if (collect($fields)->contains(fn (array $field) => PaymentFacts::isColumn($field['id']))) {
            $query->with('payment.paidAttempt');
        }
        $directory = $this->workDirectories->create($jobId);
        $path = $directory . '/export.' . self::FORMATS[$format][0];

        try {
            $snapshot = $directory . '/members.ids';
            $total = $this->snapshotMembership($query, $snapshot);
            if ($total === 0) {
                throw new RuntimeException(trans('messages.form_submission.export_empty'));
            }
            // A cheap upper bound that fails before any work is done. In item
            // mode it is only a floor - one response can be several rows - so
            // the real count is enforced again while the sheet is written.
            if ($format === 'xlsx' && ($total + 1) * count($fields) > self::MAX_XLSX_CELLS) {
                throw ValidationException::withMessages(['format' => trans('messages.form_submission.export_xlsx_limit')]);
            }
            $expiresAt = $this->exportService->fileLinkExpiresAt($form);
            $submissions = $this->snapshotSubmissions($query, $snapshot, $form, $total, $progress);
            if (in_array($format, ['pdf_zip', 'attachments_zip'], true)) {
                $this->archives->write($path, $directory, $form, $submissions, $format, $pdfNames, ($jobId === null ? [] : ['export_job_id' => $jobId]) + $renderContext);
            } elseif ($format === 'xlsx') {
                $this->writeXlsx($path, $directory, $form, $submissions, $fields, $expiresAt, $itemGroup);
            } else {
                $this->writeText($path, $form, $submissions, $fields, $format, $expiresAt, $itemGroup);
            }
            foreach (new \FilesystemIterator($directory) as $file) {
                if ($file->isFile() && $file->getPathname() !== $path && $file->getFilename() !== SubmissionExportWorkDirectory::OWNER_FILE) {
                    File::delete($file->getPathname());
                }
            }
            File::deleteDirectory($directory . '/cells');
        } catch (\Throwable $exception) {
            unset($submissions);
            File::deleteDirectory($directory);
            throw $exception;
        }

        return compact('path', 'directory', 'total', 'expiresAt');
    }

    /**
     * The group this export splits rows by, resolved against the live form.
     *
     * Returns null for every export that has ever existed, and for any format
     * where a row is not a thing. Resolving it here rather than trusting the
     * id means a group deleted between choosing the export and running it
     * produces the ordinary one-row-per-response file instead of a crash — the
     * owner gets their responses, which is the part they cannot recreate.
     *
     * @return array<string, mixed>|null
     */
    private function itemGroup(Form $form, string $format, ?string $itemGroupId): ?array
    {
        if ($itemGroupId === null || !in_array($format, ['csv', 'xlsx'], true)) {
            return null;
        }

        foreach (RepeaterSchema::repeatersIn($form->properties ?? []) as $group) {
            if ((string) ($group['id'] ?? '') === $itemGroupId) {
                return $group;
            }
        }

        return null;
    }

    private function snapshotMembership($query, string $path): int
    {
        $stream = fopen($path, 'xb');
        if ($stream === false) {
            throw new RuntimeException('Cannot create export membership snapshot.');
        }
        $total = 0;
        try {
            // One ID-only SELECT freezes membership and its original order.
            // Store it on disk before loading answers; never page a live filter.
            foreach ((clone $query)->toBase()->select('id')->cursor() as $submission) {
                $this->writeBytes($stream, $submission->id . "\n");
                $total++;
            }
        } finally {
            fclose($stream);
        }

        return $total;
    }

    private function snapshotSubmissions($query, string $path, Form $form, int $total, ?callable $progress): \Generator
    {
        $stream = fopen($path, 'rb');
        if ($stream === false) {
            throw new RuntimeException('Cannot read export membership snapshot.');
        }
        $processed = 0;
        $reportedAt = now()->getTimestamp();
        try {
            while (!feof($stream)) {
                $ids = [];
                for ($i = 0; $i < 250 && ($id = fgets($stream)) !== false; $i++) {
                    $ids[] = (int) trim($id);
                }
                if ($ids === []) {
                    break;
                }
                $batch = (clone $query)->reorder()->whereIn('id', $ids)->get()->keyBy('id');
                if ($batch->count() !== count($ids)) {
                    throw new RuntimeException(trans('messages.form_submission.export_scope_changed'));
                }
                foreach ($ids as $id) {
                    $submission = $batch->get($id);
                    $submission->setRelation('form', $form);
                    yield $submission;
                    $processed++;
                    // Also on time: a ZIP of PDFs renders one every few
                    // seconds, so 25 of them would leave the owner looking at
                    // a frozen bar, and the job's time budget unchecked, for
                    // minutes at a stretch.
                    if ($progress && ($processed % 25 === 0 || $processed === $total || now()->getTimestamp() - $reportedAt >= self::PROGRESS_INTERVAL_SECONDS)) {
                        $reportedAt = now()->getTimestamp();
                        $progress($processed, $total);
                    }
                }
            }
            if (!feof($stream) || $processed !== $total) {
                throw new RuntimeException(trans('messages.form_submission.export_scope_changed'));
            }
        } finally {
            fclose($stream);
        }
    }

    public function fields(Form $form, array $columns, string $format, ?string $itemGroupId = null): array
    {
        $itemGroup = $this->itemGroup($form, $format, $itemGroupId);
        $properties = collect(array_merge($form->properties, $form->removed_properties ?? []))->unique('id')->keyBy('id');
        $fields = [['id' => 'id', 'label' => 'id', 'type' => 'identifier']];

        if ($itemGroup !== null) {
            // Straight after the response id, so the two columns that say
            // which response a row belongs to and where it sits inside it are
            // read together. Without it, three identical-looking rows give a
            // reader no way to tell a genuine duplicate from line two of
            // three.
            $fields[] = [
                'id' => SubmissionRowExpander::ITEM_NUMBER_COLUMN,
                'label' => trans('messages.form_submission.export_item_number_header'),
                'type' => 'number',
            ];
        }

        foreach ($columns as $id => $include) {
            if (!$include || $id === 'status') {
                continue;
            }
            if ($id === 'created_at') {
                $fields[] = ['id' => $id, 'label' => trans('messages.form_submission.export_created_at_header'), 'type' => 'datetime'];
            } elseif ($parameter = SubmissionAttribution::parameterFromColumnId($id)) {
                $fields[] = ['id' => $id, 'label' => trans('messages.form_submission.attribution.' . $parameter), 'type' => 'text'];
            } elseif ($id === \App\Services\BatchFill\BatchFillProvenance::COLUMN_ID) {
                $fields[] = ['id' => $id, 'label' => \App\Services\BatchFill\BatchFillProvenance::label(), 'type' => 'text'];
            } elseif ($itemGroup !== null && $id === $itemGroupId) {
                // The group stops being one summary cell and becomes one
                // column per question inside it, in the place the group
                // itself held. Archived children are included, so answers
                // collected before a question was removed still have a column
                // to land in rather than disappearing from the report.
                foreach (SubmissionRowExpander::columns([$itemGroup], $itemGroupId, fn () => true) as $column) {
                    $fields[] = $column;
                }
            } elseif (($field = $properties->get($id)) && PaymentBlock::isProviderBlock($field)) {
                // The block holds no answer. What the owner exports it for is
                // the payment the server verified, so it becomes the payment's
                // own columns, in the place the block held.
                if (!collect($fields)->contains('id', PaymentFacts::COLUMN_PREFIX.'status')) {
                    array_push($fields, ...PaymentFacts::columns());
                }
            } elseif ($field) {
                $fields[] = ['id' => $id, 'label' => $field['name'], 'type' => $field['type']];
            } else {
                throw new RuntimeException(trans('messages.form_submission.export_scope_changed'));
            }
        }
        if ($form->showsDraftResponses() && (($columns['status'] ?? false) || ($format === 'csv' && !array_key_exists('status', $columns)))) {
            $fields[] = ['id' => 'status', 'label' => trans('messages.form_submission.export_status_header'), 'type' => 'status'];
        }
        return $fields;
    }

    private function row(Form $form, FormSubmission $submission, array $fields, bool $raw, Carbon $expiresAt): array
    {
        $display = $raw ? [] : (new FormSubmissionFormatter($form, $submission->data))
            ->withSubmissionMeta($submission->meta)
            ->outputStringsOnly()->setEmptyForNoValue()->showHiddenFields()->showRemovedFields()
            ->useSignedUrlForFiles($expiresAt)->getCleanKeyValue();
        $row = [];
        foreach ($fields as $field) {
            $id = $field['id'];
            if ($id === 'id') {
                $value = Hashids::encode($submission->id);
            } elseif ($id === 'created_at') {
                $value = $raw ? $submission->created_at->toISOString() : $submission->created_at->format('Y-m-d H:i');
            } elseif ($id === 'status') {
                $value = $submission->status === FormSubmission::STATUS_PARTIAL ? 'partial' : 'completed';
                if (!$raw) {
                    $value = trans('messages.form_submission.' . ($value === 'partial' ? 'status_in_progress' : 'status_completed'));
                }
            } elseif ($parameter = SubmissionAttribution::parameterFromColumnId($id)) {
                $value = $submission->meta['attribution'][$parameter] ?? null;
            } elseif ($id === \App\Services\BatchFill\BatchFillProvenance::COLUMN_ID) {
                $value = \App\Services\BatchFill\BatchFillProvenance::display($submission->meta ?? []);
            } elseif (PaymentFacts::isColumn($id)) {
                $value = PaymentFacts::cell($submission->payment, $id, $raw);
            } elseif ($raw) {
                $value = $submission->data[$id] ?? null;
            } else {
                // Match the final ID suffix, never a substring of another field.
                $key = collect($display)->keys()->first(fn ($key) => str_ends_with($key, ' (' . $id . ')'));
                $value = $key !== null ? $display[$key] : ($submission->data[$id] ?? '');
            }
            $row[$id] = $value;
        }
        return $row;
    }

    /**
     * Every row one response becomes.
     *
     * The shared answers are resolved once and repeated, which is not just
     * tidiness: file links are minted with an expiry, and resolving them per
     * line item would mint one per budget allocation and make a five-line
     * invoice five times as expensive to export.
     *
     * @param  array<string, mixed>|null  $itemGroup
     * @return list<array<string, mixed>>
     */
    private function rows(Form $form, FormSubmission $submission, array $fields, bool $raw, Carbon $expiresAt, ?array $itemGroup): array
    {
        $base = $this->row($form, $submission, $fields, $raw, $expiresAt);

        if ($itemGroup === null) {
            return [$base];
        }

        $groupId = (string) $itemGroup['id'];
        $answer = $submission->data[$groupId] ?? null;
        $entries = RepeaterDisplay::normalize(is_array($answer) ? $answer : []);

        $this->guardItemColumns($fields, $entries);

        $rows = [];

        foreach (range(1, max(1, count($entries))) as $number) {
            $entry = $entries[$number - 1] ?? null;
            $row = $base;

            // Blank rather than 1 when there is nothing to number, so a reader
            // can tell "no line items" from "line one of one".
            $row[SubmissionRowExpander::ITEM_NUMBER_COLUMN] = $entry === null ? '' : $number;

            foreach ($fields as $field) {
                if (!isset($field['child_id'])) {
                    continue;
                }

                $value = $entry === null ? null : ($entry[$field['child_id']] ?? null);

                // Scalars pass through untouched so a number stays a number
                // and the spreadsheet can total the column. Only a multi-value
                // answer is flattened, and to the same text every other
                // surface shows for it.
                $row[$field['id']] = is_array($value) ? RepeaterDisplay::cellText($value) : ($value ?? '');
            }

            $rows[] = $row;
        }

        return $rows;
    }

    /**
     * Refuse to drop an answer the header cannot represent.
     *
     * The header manifest is fixed before the first row is written. If the
     * form gains a question inside the driving group while the export runs,
     * later responses carry answers with nowhere to go — and silently omitting
     * them produces a file that looks complete and is not. Restarting the
     * export is cheap; discovering months later that a column was missing is
     * not.
     *
     * A renamed question is not this case. Values are matched by id, so a new
     * label lands in the same column.
     *
     * @param  list<array<string, mixed>>  $entries
     */
    private function guardItemColumns(array $fields, array $entries): void
    {
        $known = [];

        foreach ($fields as $field) {
            if (isset($field['child_id'])) {
                $known[$field['child_id']] = true;
            }
        }

        foreach ($entries as $entry) {
            foreach ($entry as $childId => $value) {
                if (!isset($known[$childId]) && RepeaterDisplay::cellText($value) !== '') {
                    throw new RuntimeException(trans('messages.form_submission.export_scope_changed'));
                }
            }
        }
    }

    private function writeText(string $path, Form $form, iterable $submissions, array $fields, string $format, Carbon $expiresAt, ?array $itemGroup = null): void
    {
        $stream = fopen($path, 'xb');
        if ($stream === false) {
            throw new RuntimeException('Cannot create export file.');
        }
        try {
            if ($format === 'csv') {
                $this->writeBytes($stream, "\xEF\xBB\xBF");
                $this->writeCsvRow($stream, array_column($fields, 'label'));
            } else {
                $this->writeBytes($stream, '{"schema_version":1,"form":' . $this->json(['id' => $form->id, 'name' => $form->title])
                    . ',"fields":' . $this->json($fields) . ',"submissions":[');
            }
            $first = true;
            foreach ($submissions as $submission) {
                foreach ($this->rows($form, $submission, $fields, $format === 'json', $expiresAt, $itemGroup) as $row) {
                    if ($format === 'csv') {
                        $this->writeCsvRow($stream, array_values($row));
                    } else {
                        $this->writeBytes($stream, ($first ? '' : ',') . $this->json((object) $row));
                    }
                    $first = false;
                }
            }
            if ($format === 'json') {
                $this->writeBytes($stream, ']}');
            }
        } finally {
            fclose($stream);
        }
    }

    private function writeXlsx(string $path, string $directory, Form $form, iterable $submissions, array $fields, Carbon $expiresAt, ?array $itemGroup = null): void
    {
        $previousCache = Settings::getCache();
        Settings::setCache(new Repository(new FileStore(new Filesystem(), $directory . '/cells')));
        $spreadsheet = new Spreadsheet();
        try {
            $textBytes = 0;
            if (count($fields) > 16384) {
                throw new RuntimeException('Excel column limit exceeded. Use JSON.');
            }
            $sheet = $spreadsheet->getActiveSheet();
            $sheet->setRightToLeft(in_array(app()->getLocale(), ['he', 'ar', 'fa', 'ur'], true));
            $sheet->freezePane('A2');
            foreach ($fields as $column => $field) {
                $this->checkXlsxText($field['label'], $textBytes);
                $letter = Coordinate::stringFromColumnIndex($column + 1);
                $sheet->setCellValueExplicit($letter . '1', $field['label'], DataType::TYPE_STRING);
                $sheet->getColumnDimension($letter)->setWidth($field['type'] === 'identifier' ? 18 : 28);
            }
            $rowNumber = 1;
            foreach ($submissions as $submission) {
                foreach ($this->rows($form, $submission, $fields, false, $expiresAt, $itemGroup) as $row) {
                    if (++$rowNumber > 1048576) {
                        throw new RuntimeException('Excel row limit exceeded. Use CSV or JSON.');
                    }
                    // The count up front can only be a floor once a response
                    // may be several rows, so the real total is checked as it
                    // accumulates. Failing here still leaves the owner a
                    // working CSV to fall back to; a file that wrote itself
                    // past Excel's limit would open truncated and look fine.
                    if ($rowNumber * count($fields) > self::MAX_XLSX_CELLS) {
                        throw ValidationException::withMessages(['format' => trans('messages.form_submission.export_xlsx_limit')]);
                    }
                    foreach ($fields as $column => $field) {
                        $value = $row[$field['id']];
                        // Shares its rule with the Google Sheets integration, so
                        // the same answer is the same kind of cell in both. It also
                        // preserves a leading zero, which the plain `is_numeric`
                        // test this replaced used to strip off an invoice number
                        // typed into a number field.
                        $number = $field['type'] === 'computed'
                            ? NumericAnswer::computedValue($value)
                            : NumericAnswer::value($field['type'], $value);
                        $type = is_bool($value) ? DataType::TYPE_BOOL : ($number !== null ? DataType::TYPE_NUMERIC : DataType::TYPE_STRING);
                        $text = is_array($value) ? $this->json($value) : (string) ($value ?? '');
                        $this->checkXlsxText($text, $textBytes);
                        $sheet->setCellValueExplicit([$column + 1, $rowNumber], is_bool($value) ? $value : ($number ?? $text), $type);
                    }
                }
            }
            $lastColumn = Coordinate::stringFromColumnIndex(count($fields));
            $sheet->setAutoFilter("A1:{$lastColumn}{$rowNumber}");
            $sheet->getStyle("A1:{$lastColumn}1")->getFont()->setBold(true);
            $sheet->getStyle("A1:{$lastColumn}1")->getFill()->setFillType('solid')->getStartColor()->setRGB('E8EEF5');
            $writer = new Xlsx($spreadsheet);
            $writer->setPreCalculateFormulas(false);
            $writer->setUseDiskCaching(true, $directory);
            $writer->save($path);
        } finally {
            $spreadsheet->disconnectWorksheets();
            Settings::setCache($previousCache);
        }
    }

    private function escapeCsv($value)
    {
        if (is_array($value)) {
            $value = $this->json($value);
        }

        if (is_string($value)) {
            return SpreadsheetFormulaGuard::escape($value, preserveNumeric: true);
        }
        return $value;
    }

    private function checkXlsxText(string $text, int &$bytes): void
    {
        // PhpSpreadsheet still builds shared-string/XML tables after reading
        // disk-cached cells. Bound those too, instead of risking an OOM that
        // cannot run cleanup or report a useful export failure.
        $bytes += strlen(htmlspecialchars($text, ENT_QUOTES | ENT_XML1, 'UTF-8'));
        if (mb_strlen($text) > 32767 || $bytes > self::MAX_XLSX_TEXT_BYTES) {
            throw ValidationException::withMessages(['format' => trans('messages.form_submission.export_xlsx_limit')]);
        }
    }

    private function json($value): string
    {
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    }

    private function writeBytes($stream, string $bytes): void
    {
        if (fwrite($stream, $bytes) !== strlen($bytes)) {
            throw new RuntimeException('Cannot write export file.');
        }
    }

    private function writeCsvRow($stream, array $row): void
    {
        if (fputcsv($stream, array_map($this->escapeCsv(...), $row), ',', '"', '') === false) {
            throw new RuntimeException('Cannot write export file.');
        }
    }
}
