<?php

namespace App\Service\Studio;

use App\Jobs\Studio\InspectStudioDocument;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Writing versions and moving the pointer between them — the only two ways
 * the library changes.
 *
 * A new version is a new file at a new key, numbered after the highest
 * existing number under a row lock, so two runs finishing on the same
 * document at once cannot both claim the same number. Making a version
 * current copies its inspection onto the document, so the library's health
 * always describes the file people will download.
 */
class StudioVersioning
{
    public function __construct(
        private StudioStorage $storage,
        private StudioInspector $inspector,
    ) {
    }

    public function createVersion(
        StudioDocument $document,
        ?StudioDocumentVersion $parent,
        string $contents,
        string $format,
        ?StudioRun $run = null,
        ?User $user = null,
        ?string $filename = null,
    ): StudioDocumentVersion {
        if (! in_array($format, StudioDocument::FORMATS, true)) {
            throw new InvalidArgumentException("Unsupported studio format [{$format}].");
        }

        $filename = StudioStorage::safeFilename($filename ?? $document->original_filename, $format);

        $version = DB::transaction(function () use ($document, $parent, $contents, $format, $run, $user, $filename) {
            $locked = StudioDocument::withTrashed()->whereKey($document->id)->lockForUpdate()->firstOrFail();
            $number = $locked->nextVersionNumber();
            $path = $this->storage->versionPath($locked, $number, $filename);

            $this->storage->put($path, $contents);

            return StudioDocumentVersion::create([
                'document_id' => $locked->id,
                'number' => $number,
                'parent_version_id' => $parent?->id,
                'run_id' => $run?->id,
                'storage_path' => $path,
                'sha256' => hash('sha256', $contents),
                'size' => strlen($contents),
                'format' => $format,
                'created_by' => $user?->id ?? $run?->created_by,
                'created_at' => now(),
            ]);
        });

        InspectStudioDocument::dispatch($version->id)->afterCommit();

        return $version;
    }

    /**
     * Point the document at one of its own versions. Nothing is deleted.
     */
    public function makeCurrent(StudioDocument $document, StudioDocumentVersion $version): void
    {
        if ($version->document_id !== $document->id) {
            throw new InvalidArgumentException('A document can only point at its own versions.');
        }

        $document->forceFill(['current_version_id' => $version->id])->save();
        $document->setRelation('currentVersion', $version);

        $this->inspector->syncDocument($document, $version);

        if (! $version->isInspected()) {
            InspectStudioDocument::dispatch($version->id)->afterCommit();
        }
    }
}
