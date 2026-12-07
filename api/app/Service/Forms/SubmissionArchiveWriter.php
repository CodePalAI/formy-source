<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\SubmissionPdfFreshness;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SignedResponseAmendedException;
use App\Services\Pdf\PdfDriver;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Vinkla\Hashids\Facades\Hashids;
use ZipArchive;

class SubmissionArchiveWriter
{
    /** One folder per response id, holding `submission.pdf` (the documented layout). */
    public const PDF_NAMES_REFERENCE = 'reference';

    /**
     * Formy batch fill: one file per response named by its running number and
     * first short answer, e.g. "QA-001046 · משה כהן.pdf", for a treasurer who
     * prints the receipts. The manifest still maps each file to its id.
     */
    public const PDF_NAMES_READABLE = 'readable';

    public const PDF_NAMES = [self::PDF_NAMES_REFERENCE, self::PDF_NAMES_READABLE];

    private const READABLE_LABEL_LENGTH = 40;

    private const READABLE_NAME_LENGTH = 90;

    public function __construct(private SubmissionPdfRenderer $renderer, private SubmissionFilePathService $paths)
    {
    }

    public static function supportsPdf(): bool
    {
        return (bool) config('pdf.enabled', false) && app(PdfDriver::class)->producesRealPdfs();
    }

    /**
     * @param  array<string, mixed>  $renderContext  What this export is (job, pass), for reports about its PDF renders.
     */
    public function write(string $path, string $directory, Form $form, iterable $submissions, string $format, string $pdfNames = self::PDF_NAMES_REFERENCE, array $renderContext = []): void
    {
        if ($format === 'pdf_zip') {
            // One browser for the whole archive instead of a launch per PDF.
            $this->renderer->withSharedBrowser(
                fn () => $this->writeArchive($path, $directory, $form, $submissions, $format, $pdfNames),
                ['form_id' => $form->id] + $renderContext,
            );

            return;
        }

        $this->writeArchive($path, $directory, $form, $submissions, $format, $pdfNames);
    }

    private function writeArchive(string $path, string $directory, Form $form, iterable $submissions, string $format, string $pdfNames): void
    {
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('Cannot create export archive.');
        }
        $indexPath = $directory . '/manifest.jsonl';
        $index = fopen($indexPath, 'xb');
        if ($index === false) {
            $zip->close();
            throw new RuntimeException('Cannot create export manifest.');
        }
        $sequence = 0;
        $readableNames = [];
        try {
            foreach ($submissions as $submission) {
                $reference = Hashids::encode($submission->id);
                if ($format === 'pdf_zip') {
                    try {
                        [$disk, $storedPath, $evidence] = $this->pdf($form, $submission);
                    } catch (SignedResponseAmendedException) {
                        // Changed after signing, its answers have no signed
                        // PDF; one such response must not sink the archive.
                        $this->index($index, ['submission_id' => $reference, 'kind' => 'pdf_withheld', 'reason' => 'edited_after_signing']);
                        continue;
                    }
                    $entry = $reference . '/submission.pdf';
                    if ($pdfNames === self::PDF_NAMES_READABLE) {
                        $entry = $this->readablePdfEntry($form, $submission, $reference, $readableNames);
                    }
                    $this->addStoredFile($zip, $directory, ++$sequence, $disk, $storedPath, $entry, $evidence);
                    $this->index($index, ['submission_id' => $reference, 'file' => $entry, 'kind' => 'pdf']
                        + ($evidence === null ? [] : ['evidence' => $evidence]));
                    continue;
                }

                $this->index($index, ['submission_id' => $reference, 'kind' => 'submission']);
                $properties = collect(array_merge($form->properties, $form->removed_properties ?? []))->unique('id');
                foreach ($properties as $property) {
                    $fieldId = $property['id'];
                    if (!SubmissionFilePathService::carriesUploads($property)) {
                        continue;
                    }
                    $value = $submission->data[$fieldId] ?? null;
                    $values = is_array($value) ? $value : [$value];
                    foreach ($values as $filename) {
                        if ($filename === null || $filename === '') {
                            continue;
                        }
                        if (!is_string($filename)) {
                            throw new RuntimeException(trans('messages.form_submission.export_file_unavailable'));
                        }
                        $base = ['submission_id' => $reference, 'field_id' => $fieldId, 'label' => $property['name']];
                        if (str_starts_with($filename, 'data:') || preg_match('#^https?://#i', $filename)) {
                            // These are answers, not registered uploads. Never fetch URLs.
                            $this->index($index, $base + ['kind' => 'non_upload', 'reason' => str_starts_with($filename, 'data:') ? 'inline_signature' : 'external_url']);
                            continue;
                        }
                        $decodedName = urldecode($filename);
                        if (in_array($decodedName, ['.', '..'], true) || preg_match('/[\x00-\x1f\x7f]/', $decodedName)) {
                            throw new RuntimeException(trans('messages.form_submission.export_file_unavailable'));
                        }
                        $storedPath = FileUploadPathService::getFileUploadPath($form->id, $decodedName);
                        $registered = FormSubmissionFile::query()
                            ->where('form_submission_id', $submission->id)
                            // Registry workspace metadata records where the
                            // upload originated; forms can subsequently move.
                            ->where('path_hash', hash('sha256', $storedPath))
                            ->where('path', $storedPath)
                            ->where('disk', $this->paths->uploadsDisk())
                            ->first();
                        if ($registered === null) {
                            throw new RuntimeException(trans('messages.form_submission.export_file_unavailable'));
                        }
                        $entry = $reference . '/' . ++$sequence . '-' . $this->safeName(urldecode($filename));
                        $this->addStoredFile($zip, $directory, $sequence, $registered->disk, $registered->path, $entry);
                        $this->index($index, $base + ['kind' => 'upload', 'name' => urldecode($filename), 'file' => $entry]);
                    }
                }
            }
            fclose($index);
            $index = null;
            if (!$zip->addFile($indexPath, 'manifest.jsonl')) {
                throw new RuntimeException('Cannot add export manifest.');
            }
            if (!$zip->close()) {
                throw new RuntimeException('Cannot finalize export archive.');
            }
            $zip = null;
        } finally {
            if (is_resource($index)) {
                fclose($index);
            }
            if ($zip !== null) {
                $zip->close();
            }
        }
    }

    private function pdf(Form $form, FormSubmission $submission): array
    {
        if (!self::supportsPdf()) {
            throw new RuntimeException(trans('messages.form_submission.pdf_unavailable'));
        }
        if (SignedPdfArtifact::appliesTo($submission)) {
            $artifact = app(SignedPdfArtifact::class)->ensure($form, $submission, $this->renderer);

            return [$artifact['disk'], $artifact['path'], array_intersect_key($artifact, array_flip([
                'pdf_sha256', 'answers_sha256', 'byte_length', 'generated_at', 'recorded_at', 'provenance', 'revision', 'scope',
            ]))];
        }
        $disk = $this->paths->pdfDisk();
        $path = SubmissionPdfPathResolver::pathFor($form, $submission);
        if ($submission->pdf_path !== $path || SubmissionPdfFreshness::isStale($submission, $disk, $path)) {
            // Use the canonical renderer and freshness rules; never touch the
            // immutable per-stage signing archive or fall back to a stale PDF.
            $bytes = $this->renderer->renderSubmission($form, $submission);
            if (!str_starts_with($bytes, '%PDF-')) {
                throw new RuntimeException(trans('messages.form_submission.pdf_unavailable'));
            }
            $path = app(\App\Services\Pdf\SubmissionPdfCache::class)->store($form, $submission, $bytes);
            unset($bytes);
        }
        return [$disk, $path, null];
    }

    private function addStoredFile(ZipArchive $zip, string $directory, int $sequence, string $disk, string $path, string $entry, ?array $evidence = null): void
    {
        $source = Storage::disk($disk)->readStream($path);
        if (!is_resource($source)) {
            throw new RuntimeException(trans('messages.form_submission.export_file_unavailable'));
        }
        $localPath = $directory . '/object-' . $sequence;
        $target = fopen($localPath, 'xb');
        try {
            $expectedSize = Storage::disk($disk)->size($path);
            if ($target === false || stream_copy_to_stream($source, $target) !== $expectedSize) {
                throw new RuntimeException(trans('messages.form_submission.export_file_unavailable'));
            }
        } finally {
            fclose($source);
            if (is_resource($target)) {
                fclose($target);
            }
        }
        if ($evidence !== null && (filesize($localPath) !== $evidence['byte_length']
            || !hash_equals($evidence['pdf_sha256'], hash_file('sha256', $localPath)))) {
            throw new RuntimeException('Signed PDF changed during export.');
        }
        if (!$zip->addFile($localPath, $entry)) {
            throw new RuntimeException('Cannot add export file.');
        }
    }

    private function safeName(string $name): string
    {
        $name = preg_replace('/[^\pL\pN._ -]/u', '_', $name);
        return mb_strcut(trim($name, '. '), 0, 150, 'UTF-8') ?: 'file';
    }

    /**
     * "QA-001046 · משה כהן.pdf": the response's running number, then its first
     * short visible text answer; the id stands in for whichever is missing, so
     * a name always says which response it is. Unique within the archive.
     *
     * @param  array<string, true>  $used  lower-cased names already in the archive
     */
    private function readablePdfEntry(Form $form, FormSubmission $submission, string $reference, array &$used): string
    {
        $data = is_array($submission->data) ? $submission->data : [];
        $number = null;
        $label = null;
        foreach ($form->properties ?? [] as $property) {
            if (($property['type'] ?? null) !== 'text') {
                continue;
            }
            $value = $data[$property['id'] ?? ''] ?? null;
            if (!is_scalar($value) || trim((string) $value) === '') {
                continue;
            }
            if (!empty($property['generates_auto_increment_id'])) {
                $number ??= $this->filenamePart((string) $value, self::READABLE_LABEL_LENGTH);
            } elseif ($label === null && empty($property['hidden']) && empty($property['generates_uuid'])
                && empty($property['multi_lines'])) {
                $label = $this->filenamePart((string) $value, self::READABLE_LABEL_LENGTH);
            }
        }

        $parts = array_values(array_filter([$number ?: null, $label ?: null]));
        if ($number === null || $number === '') {
            $parts[] = $reference;
        }
        $base = $this->filenamePart(implode(' · ', $parts), self::READABLE_NAME_LENGTH) ?: $reference;
        if (preg_match('/^(con|prn|aux|nul|com\d|lpt\d)$/i', $base)) {
            $base = '_' . $base;
        }

        $name = $base . '.pdf';
        for ($copy = 2; isset($used[mb_strtolower($name, 'UTF-8')]); $copy++) {
            $name = $base . ' (' . $copy . ').pdf';
        }
        $used[mb_strtolower($name, 'UTF-8')] = true;

        return $name;
    }

    /**
     * A piece of a file name every system accepts: no path separators,
     * reserved or control characters, no direction overrides that could
     * disguise the extension, single spaces, no leading or trailing dots.
     */
    private function filenamePart(string $value, int $length): string
    {
        if (class_exists(\Normalizer::class)) {
            $value = \Normalizer::normalize($value, \Normalizer::FORM_C) ?: $value;
        }
        $value = preg_replace('/[\p{Cc}\p{Cf}\x{2028}\x{2029}]/u', '', $value) ?? '';
        $value = preg_replace('#[\\\\/:*?"<>|]#u', '-', $value) ?? '';
        $value = preg_replace('/\s+/u', ' ', $value) ?? '';
        $value = mb_substr($this->trimEdges($value), 0, $length, 'UTF-8');

        return $this->trimEdges($value);
    }

    private function trimEdges(string $value): string
    {
        return preg_replace('/^[\s.\x{00B7}]+|[\s.\x{00B7}]+$/u', '', $value) ?? '';
    }

    private function index($stream, array $entry): void
    {
        if (fwrite($stream, json_encode($entry, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n") === false) {
            throw new RuntimeException('Cannot write export manifest.');
        }
    }
}
