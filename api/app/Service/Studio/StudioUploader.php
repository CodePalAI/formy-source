<?php

namespace App\Service\Studio;

use App\Jobs\Studio\InspectStudioDocument;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\DocTextExtractor;
use App\Service\AI\DocxTextExtractor;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Takes one uploaded file into the library: proves what it is from its bytes,
 * refuses what is not a form, stores it as version 1 and queues inspection.
 *
 * The format is decided by content, never by the name or the browser's mime
 * type: a PDF starts with `%PDF-`, a DOCX is a ZIP holding
 * `word/document.xml`, a DOC is an OLE compound file with a WordDocument
 * stream. A file that claims `.doc` but is really a DOCX is stored as the
 * DOCX it is.
 */
class StudioUploader
{
    private const OLE_MAGIC = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";

    public function __construct(private StudioStorage $storage)
    {
    }

    /**
     * @return array{document?: StudioDocument, code?: string, message?: string, duplicate_of?: string}
     */
    public function store(Workspace $workspace, User $user, UploadedFile $file, ?string $folder): array
    {
        $path = (string) $file->getRealPath();

        if (! $file->isValid() || $path === '' || ! is_file($path)) {
            return $this->reject('unreadable');
        }

        return $this->storePath($workspace, $user, $path, (string) $file->getClientOriginalName(), $folder, null);
    }

    /**
     * The same, for bytes the studio made itself (a generated form).
     *
     * @return array{document?: StudioDocument, code?: string, message?: string, duplicate_of?: string}
     */
    public function storeContents(Workspace $workspace, User $user, string $contents, string $name, ?string $folder, ?string $title = null): array
    {
        $path = tempnam(sys_get_temp_dir(), 'formy-studio-');
        if ($path === false || file_put_contents($path, $contents) === false) {
            return $this->reject('failed');
        }

        try {
            return $this->storePath($workspace, $user, $path, $name, $folder, $title);
        } finally {
            @unlink($path);
        }
    }

    /**
     * @return array{document?: StudioDocument, code?: string, message?: string, duplicate_of?: string}
     */
    private function storePath(Workspace $workspace, User $user, string $path, string $name, ?string $folder, ?string $title): array
    {
        $maxKilobytes = (int) config('studio.upload.max_kilobytes', 25 * 1024);

        $size = (int) filesize($path);
        if ($size > $maxKilobytes * 1024) {
            return $this->reject('too_large', ['size' => (int) round($maxKilobytes / 1024)]);
        }
        if ($size === 0) {
            return $this->reject('unreadable');
        }

        $format = self::detectFormat($path);
        if ($format === null) {
            return $this->reject('unsupported');
        }

        $sha256 = (string) hash_file('sha256', $path);
        $duplicate = StudioDocument::forWorkspace($workspace)
            ->whereHas('versions', fn ($query) => $query->where('sha256', $sha256))
            ->first(['id', 'title', 'folder']);

        // Said with where the same file already is, as the upload list shows it.
        if ($duplicate !== null) {
            return [
                'code' => 'duplicate',
                'message' => StudioHebrew::trans($duplicate->folder ? 'studio.upload.duplicate_in_folder' : 'studio.upload.duplicate', [
                    'title' => (string) $duplicate->title,
                    'folder' => (string) $duplicate->folder,
                ], null, null),
                'duplicate_of' => (string) $duplicate->id,
            ];
        }

        $document = new StudioDocument([
            'workspace_id' => $workspace->id,
            'folder' => self::normalizeFolder($folder),
            'title' => $title !== null && trim($title) !== '' ? Str::limit(trim($title), 490, '') : StudioInspector::defaultTitle($name),
            'original_filename' => Str::limit($name, 490, ''),
            'format' => $format,
            'inspection_status' => StudioDocument::INSPECTION_PENDING,
            'created_by' => $user->id,
        ]);
        $document->id = $document->newUniqueId();

        $storagePath = $this->storage->versionPath($document, 1, StudioStorage::safeFilename($name, $format));

        try {
            $stream = fopen($path, 'rb');
            try {
                $this->storage->put($storagePath, $stream);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }

            $version = DB::transaction(function () use ($document, $user, $storagePath, $sha256, $size, $format) {
                $document->save();

                $version = StudioDocumentVersion::create([
                    'document_id' => $document->id,
                    'number' => 1,
                    'storage_path' => $storagePath,
                    'sha256' => $sha256,
                    'size' => $size,
                    'format' => $format,
                    'created_by' => $user->id,
                    'created_at' => now(),
                ]);

                $document->forceFill(['current_version_id' => $version->id])->save();

                return $version;
            });
        } catch (Throwable $exception) {
            Log::warning('Studio upload failed', [
                'workspace_id' => $workspace->id,
                'error' => $exception->getMessage(),
            ]);
            rescue(fn () => $this->storage->disk()->delete($storagePath), report: false);

            return $this->reject('failed');
        }

        InspectStudioDocument::dispatch($version->id)->afterCommit();

        StudioAudit::record(StudioAudit::UPLOADED, $workspace->id, $user, $document, [
            'document_id' => $document->id,
            'format' => $format,
            'size' => $size,
            'sha256' => $sha256,
        ]);

        return ['document' => $document->fresh(['currentVersion'])];
    }

    /**
     * pdf, docx or doc — read from the bytes; null for anything else.
     */
    public static function detectFormat(string $path): ?string
    {
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            return null;
        }

        try {
            $head = (string) fread($handle, 1024);
        } finally {
            fclose($handle);
        }

        // The PDF spec lets a header sit anywhere in the first 1024 bytes.
        if (str_contains($head, '%PDF-')) {
            return StudioDocument::FORMAT_PDF;
        }

        if (str_starts_with($head, "PK\x03\x04")) {
            return DocxTextExtractor::isWordDocument($path) ? StudioDocument::FORMAT_DOCX : null;
        }

        if (str_starts_with($head, self::OLE_MAGIC)) {
            return DocTextExtractor::isWordDocument($path) ? StudioDocument::FORMAT_DOC : null;
        }

        return null;
    }

    public static function normalizeFolder(?string $folder): ?string
    {
        if ($folder === null) {
            return null;
        }

        $parts = array_filter(
            array_map(
                static fn (string $part) => trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', '', $part)),
                preg_split('#[/\\\\]+#', $folder) ?: [],
            ),
            static fn (string $part) => $part !== '' && $part !== '.' && $part !== '..',
        );

        $normalized = implode('/', $parts);

        return $normalized === '' ? null : Str::limit($normalized, 500, '');
    }

    /**
     * @return array{code: string, message: string}
     */
    private function reject(string $code, array $replace = []): array
    {
        return ['code' => $code, 'message' => trans('studio.upload.' . $code, $replace)];
    }
}
