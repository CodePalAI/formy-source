<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use RuntimeException;
use ZipArchive;

/**
 * Builds the export ZIP: one file per document (current or original
 * version), in its library folder and in the format it was uploaded in (a
 * changed DOC converted back from the DOCX the engine edited), plus
 * `report.csv` — UTF-8 with a BOM, so Excel opens the Hebrew correctly —
 * listing what went in, any conversion and how it went, and what is still
 * open on each document. A file that could not be converted goes in as it
 * is, and the report says so.
 */
class StudioExporter
{
    /** The health flags the report names: any library's, never one organisation's. */
    private const REPORTED_HEALTH = ['untagged', 'outdated_year'];

    public const INCLUDE_CURRENT = 'current';
    public const INCLUDE_ORIGINAL = 'original';

    private const BOM = "\xEF\xBB\xBF";

    /** Seconds an export spends converting, within its job's 290. */
    private const CONVERT_BUDGET_SECONDS = 200;

    public function __construct(
        private StudioStorage $storage,
        private StudioOriginalFormat $original,
    ) {
    }

    /**
     * @param  list<string>  $documentIds
     * @param  list<string>  $formats  no longer read: every file goes out in the format it came in
     * @param  callable(int, int): void|null  $progress
     * @return array{path: string, written: int, missing: int, converted: int, converted_with_note: int, kept_docx: int, conversion_failed: int}
     */
    public function build(int $workspaceId, string $exportId, array $documentIds, string $include, array $formats = [], ?callable $progress = null): array
    {
        $deadline = microtime(true) + self::CONVERT_BUDGET_SECONDS;
        $directory = storage_path('app/tmp/studio-export-' . $exportId);
        File::ensureDirectoryExists($directory);
        $zipPath = $directory . '/export.zip';

        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Cannot create the export archive.');
        }

        $rows = [];
        $names = [];
        $written = 0;
        $missing = 0;
        $converted = 0;
        $noted = 0;
        $kept = 0;
        $failed = 0;
        $total = count($documentIds);
        $processed = 0;

        try {
            foreach (array_chunk($documentIds, 100) as $chunk) {
                $documents = StudioDocument::forWorkspace($workspaceId)
                    ->whereIn('id', $chunk)
                    ->with(['currentVersion', 'versions' => fn ($query) => $query->select(['id', 'document_id', 'number', 'storage_path', 'sha256', 'format', 'created_at'])])
                    ->get();
                // The version numbers and counts people see (StudioVersionNumbers).
                StudioVersionNumbers::apply($documents);

                foreach ($documents as $document) {
                    $processed++;
                    $version = $include === self::INCLUDE_ORIGINAL
                        ? $document->versions->firstWhere('number', 1)
                        : $document->currentVersion;

                    if ($version === null) {
                        continue;
                    }

                    $entry = null;
                    $file = $this->original->file(
                        $document,
                        $version,
                        StudioOriginalFormat::uploadedFormat($document),
                        max(0, (int) floor($deadline - microtime(true))),
                    );
                    $converted += $file['conversion'] === StudioOriginalFormat::CONVERTED ? 1 : 0;
                    $noted += $file['conversion'] === StudioOriginalFormat::CONVERTED && $file['flagged'] ? 1 : 0;
                    $kept += $file['conversion'] === StudioOriginalFormat::KEPT_DOCX ? 1 : 0;
                    $failed += in_array($file['conversion'], [StudioOriginalFormat::FAILED, StudioOriginalFormat::UNAVAILABLE], true) ? 1 : 0;
                    try {
                        $local = $directory . '/' . $version->id;
                        $bytes = $this->storage->get($file['path']);
                        File::put($local, $bytes);
                        // The fingerprint of the file in the archive, converted or not.
                        $file['sha256'] = hash('sha256', $bytes);
                        unset($bytes);
                        $entry = $this->uniqueName($names, $document, $file['format']);
                        $zip->addFile($local, $entry);
                        $written++;
                    } catch (\Throwable) {
                        $missing++;
                    }

                    $rows[] = $this->row($document, $version, $entry, $file);
                }

                if ($progress !== null) {
                    $progress($processed, $total);
                }
            }

            $zip->addFromString('report.csv', $this->csv($rows));
            $zip->close();

            $stored = $this->storage->exportPath($workspaceId, $exportId);
            $stream = fopen($zipPath, 'rb');
            try {
                $this->storage->put($stored, $stream);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }

            return ['path' => $stored, 'written' => $written, 'missing' => $missing, 'converted' => $converted, 'converted_with_note' => $noted, 'kept_docx' => $kept, 'conversion_failed' => $failed];
        } finally {
            File::deleteDirectory($directory);
        }
    }

    /**
     * @param  array<string, true>  $names
     */
    private function uniqueName(array &$names, StudioDocument $document, string $format): string
    {
        $base = StudioStorage::safeFilename($document->original_filename, $format);
        $folder = self::safeFolder((string) $document->folder);
        $folder = $folder === '' ? '' : $folder . '/';
        $name = $folder . $base;
        $counter = 2;

        while (isset($names[mb_strtolower($name)])) {
            $name = $folder . pathinfo($base, PATHINFO_FILENAME) . ' (' . $counter++ . ').' . $format;
        }
        $names[mb_strtolower($name)] = true;

        return $name;
    }

    /**
     * The library folder as uploaded — Hebrew, parentheses, dashes and all —
     * minus what no file system takes and any `.`/`..` segment.
     */
    public static function safeFolder(string $folder): string
    {
        $segments = [];

        foreach (explode('/', str_replace('\\', '/', $folder)) as $segment) {
            $segment = (string) preg_replace('/[:*?"<>|\x00-\x1F\x7F]+/u', ' ', $segment);
            $segment = trim((string) preg_replace('/\s+/u', ' ', $segment), " .\t\n\r");

            if ($segment !== '') {
                $segments[] = $segment;
            }
        }

        return implode('/', $segments);
    }

    /**
     * @param  array{path: string, format: string, conversion: ?string, flagged?: bool, sha256?: string}  $file
     * @return array<string, string>
     */
    private function row(StudioDocument $document, StudioDocumentVersion $version, ?string $entry, array $file): array
    {
        return [
            'document_id' => $document->id,
            'title' => $document->title,
            'form_code' => (string) $document->form_code,
            'version_label' => (string) $document->version_label,
            // What is in the archive.
            'format' => $file['format'],
            'conversion' => $file['conversion'] === null ? '' : trans('studio.export.conversion.' . StudioOriginalFormat::noteKey($file), [], 'he'),
            'original_filename' => $document->original_filename,
            'exported_version' => (string) $version->shownNumber(),
            'exported_file' => $entry ?? trans('studio.export.report.missing', [], 'he'),
            'sha256' => $file['sha256'] ?? $version->sha256,
            'versions' => (string) $document->versions_count,
            // As dates are written in Israel: 17.10.2026 09:30.
            'last_change' => $document->currentVersion?->created_at?->copy()->timezone((string) config('studio.timezone', 'Asia/Jerusalem'))->format('d.m.Y H:i') ?? '',
            // The generic signals only; what one organisation's library is checked for stays inside.
            'health' => implode(', ', array_map(
                static fn (string $flag) => trans('studio.export.health.' . $flag, [], 'he'),
                array_values(array_intersect($document->healthFlags(), self::REPORTED_HEALTH)),
            )),
        ];
    }

    /**
     * @param  list<array<string, string>>  $rows
     */
    private function csv(array $rows): string
    {
        $handle = fopen('php://temp', 'r+');
        $columns = ['document_id', 'title', 'form_code', 'version_label', 'format', 'conversion', 'original_filename', 'exported_version', 'exported_file', 'sha256', 'versions', 'last_change', 'health'];

        fputcsv($handle, array_map(static fn (string $column) => trans('studio.export.report.' . $column, [], 'he'), $columns), escape: '');
        foreach ($rows as $row) {
            fputcsv($handle, array_map(static fn (string $column) => self::cell($row[$column] ?? ''), $columns), escape: '');
        }

        rewind($handle);
        $csv = (string) stream_get_contents($handle);
        fclose($handle);

        return self::BOM . $csv;
    }

    /**
     * A leading =, +, - or @ would be read by Excel as a formula. Every CSV
     * the studio writes puts its cells through here: this report, and the
     * audit log ({@see StudioAuditLog::csvRow()}).
     */
    public static function cell(string $value): string
    {
        return preg_match('/^[=+\-@\t\r]/', $value) === 1 ? "'" . $value : Str::limit($value, 2000, '');
    }
}
