<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileReference;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfPathResolver;
use Throwable;

/**
 * Resolves every storage object a submission owns.
 *
 * Two disks are in play. Uploads and signatures land on the default disk under
 * `forms/{id}/submissions`; the rendered submission PDF lands on
 * `config('pdf.disk')`, which may be a different disk entirely. Callers that
 * delete objects therefore need the disk name alongside the path, so the
 * descriptor form (`withDisk`) is the primary API and the plain path list is a
 * convenience for the uploads disk only.
 */
class SubmissionFilePathService
{
    /**
     * Whether a field definition can hold an uploaded file.
     *
     * A `url` field with `file_upload` is a file field in every way that
     * matters — the same store path, the same storage billing, the same
     * renderer — and every consumer has to agree about that, or a form that
     * collects files only that way silently delivers nothing.
     *
     * @param  array<string, mixed>|\ArrayAccess<string, mixed> $property
     */
    public static function carriesUploads($property): bool
    {
        $type = $property['type'] ?? null;

        return in_array($type, ['files', 'signature'], true)
            || ($type === 'url' && ($property['file_upload'] ?? false));
    }

    /**
     * Upload paths derived from a snapshot of a submission's answers.
     *
     * `removed_properties` is consulted as well as the live properties: a field
     * deleted from the form after a response came in still has files on disk,
     * and forgetting it is how uploads become permanently orphaned.
     *
     * @return list<string>
     */
    public function fromData(Form $form, array $data): array
    {
        $fileFieldIds = collect($form->properties)
            ->concat(collect($form->removed_properties))
            ->filter(fn ($property) => self::carriesUploads($property))
            ->pluck('id')
            ->filter()
            ->map(fn ($id) => (string) $id)
            ->all();

        return collect($data)
            ->filter(fn ($value, $key) => $value && in_array((string) $key, $fileFieldIds, true))
            ->flatMap(fn ($value) => is_array($value) ? $value : [$value])
            ->filter(fn ($fileName) => is_string($fileName) && $this->isStoredFileName($fileName))
            ->map(fn (string $fileName) => FileUploadPathService::getFileUploadPath(
                $form->id,
                urldecode($fileName)
            ))
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Whether an answer value names an object on disk.
     *
     * A signature field carries either an uploaded filename or an inline
     * `data:image/png;base64,...` URI, and a file field can hold a full URL for
     * a remote asset. Neither is a storage path: `FileUploadPathService`
     * rejects the separators they contain, so passing one through aborts the
     * whole submission rather than merely skipping a non-file value.
     */
    private function isStoredFileName(string $value): bool
    {
        if ($value === '') {
            return false;
        }

        if (str_starts_with($value, 'data:')) {
            return false;
        }
        if (str_starts_with($value, 'native-file:')) {
            try {
                SubmissionFileReference::fromString($value);

                return false;
            } catch (SubmissionFileException) {
                // A similar-looking legacy filename is not an inventory reference.
            }
        }

        $decoded = urldecode($value);

        return !str_contains($decoded, '/')
            && !str_contains($decoded, '\\')
            && !str_contains($value, '/')
            && !str_contains($value, '\\');
    }

    /**
     * The same paths as {@see fromData}, each tagged with the disk it lives on.
     *
     * @return list<array{path: string, disk: string}>
     */
    public function descriptorsFromData(Form $form, array $data): array
    {
        $uploadsDisk = $this->uploadsDisk();

        return collect($this->fromData($form, $data))
            ->map(fn (string $path) => ['path' => $path, 'disk' => $uploadsDisk])
            ->all();
    }

    /**
     * The stamp and signature layers stored beside a stamped signature.
     *
     * They are not answers, so {@see descriptorsFromData} never sees them; the
     * record in `meta.signature_stamps` is what names them.
     *
     * @return list<array{path: string, disk: string}>
     */
    public function stampDescriptors(FormSubmission $submission): array
    {
        $records = $submission->meta['signature_stamps'] ?? null;
        if (!is_array($records) || $submission->form_id === null) {
            return [];
        }

        return $this->stampFileDescriptors((int) $submission->form_id, collect($records)
            ->flatMap(fn ($record) => \App\Services\Signature\SignatureStamps::fileNames(is_array($record) ? $record : null))
            ->all());
    }

    /**
     * @param  list<string>  $names  stored stamp-layer names
     * @return list<array{path: string, disk: string}>
     */
    public function stampFileDescriptors(int $formId, array $names): array
    {
        $uploadsDisk = $this->uploadsDisk();

        return collect($names)
            ->filter(fn ($name) => is_string($name) && $this->isStoredFileName($name))
            ->unique()
            ->map(fn (string $name) => ['path' => FileUploadPathService::getFileUploadPath($formId, $name), 'disk' => $uploadsDisk])
            ->values()
            ->all();
    }

    /**
     * The rendered PDF artefact, if this submission has one.
     *
     * Returns the stored `pdf_path` in preference to the resolver's canonical
     * path so that an artefact written under an older filename convention is
     * still cleaned up rather than stranded.
     *
     * @return list<array{path: string, disk: string}>
     */
    public function pdfDescriptors(FormSubmission $submission): array
    {
        $storedPath = trim((string) ($submission->pdf_path ?? ''));
        // Records a repair replaced keep their bytes until the submission goes.
        $artifacts = collect($submission->meta['signed_pdf_artifacts'] ?? [])
            ->values()
            ->merge(is_array($submission->meta[SignedPdfArtifact::SUPERSEDED_META_KEY] ?? null)
                ? $submission->meta[SignedPdfArtifact::SUPERSEDED_META_KEY]
                : [])
            ->filter(fn ($record) => is_array($record)
                && is_string($record['path'] ?? null)
                && is_string($record['disk'] ?? null))
            ->map(fn ($record) => ['path' => $record['path'], 'disk' => $record['disk'], 'workspace_id' => null])
            ->values()
            ->all();
        if ($storedPath === '') {
            return $artifacts;
        }

        $paths = [$storedPath];

        $form = $submission->form;

        if ($form !== null) {
            try {
                $canonical = SubmissionPdfPathResolver::pathFor($form, $submission);

                if ($canonical !== $storedPath) {
                    $paths[] = $canonical;
                }
            } catch (Throwable $exception) {
                // An unpersisted model can't yield a canonical path; the stored
                // one is still valid and is what we actually need to remove.
                report($exception);
            }
        }

        $pdfDisk = $this->pdfDisk();

        return collect($artifacts)->concat(collect($paths)
            ->unique()
            ->map(fn (string $path) => ['path' => $path, 'disk' => $pdfDisk]))
            ->unique(fn ($descriptor) => $descriptor['disk'] . '|' . $descriptor['path'])
            ->values()
            ->all();
    }

    public function uploadsDisk(): string
    {
        return (string) config('filesystems.default');
    }

    public function pdfDisk(): string
    {
        return (string) (config('pdf.disk') ?: config('filesystems.default'));
    }
}
