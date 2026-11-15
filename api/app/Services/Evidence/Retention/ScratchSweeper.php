<?php

namespace App\Services\Evidence\Retention;

use App\Models\Evidence\EvidenceRequest;
use Illuminate\Support\Facades\Storage;

class ScratchSweeper
{
    public function __construct(private EvidenceDeletion $deletions)
    {
    }

    public function sweep(): array
    {
        $days = (int) config('evidence.retention.scratch_days', 7);
        $cutoff = now()->subDays($days);
        $diskName = (string) config('evidence.staging_disk', 'local');
        $disk = Storage::disk($diskName);
        $deletedRequestDirs = 0;
        $deletedOrphans = 0;
        $deletedPackages = 0;

        EvidenceRequest::query()
            ->whereIn('status', [EvidenceRequest::STATUS_CANCELLED, EvidenceRequest::STATUS_FAILED])
            ->where('updated_at', '<', $cutoff)
            ->lazyById(100)
            ->each(function (EvidenceRequest $request) use ($disk, &$deletedRequestDirs) {
                if ($this->shouldPreserve($request)) {
                    return;
                }
                if ($disk->deleteDirectory('evidence/staging/' . $request->id)) {
                    $deletedRequestDirs++;
                }
            });

        foreach ($disk->directories('evidence/staging') as $directory) {
            $requestId = basename($directory);
            if (EvidenceRequest::query()->whereKey($requestId)->exists()) {
                continue;
            }
            $old = true;
            foreach ($disk->allFiles($directory) as $file) {
                if ($disk->lastModified($file) >= $cutoff->timestamp) {
                    $old = false;
                    break;
                }
            }
            if ($old && $disk->deleteDirectory($directory)) {
                $deletedOrphans++;
            }
        }

        $storage = Storage::disk((string) config('evidence.storage_disk', $diskName));
        EvidenceRequest::query()
            ->whereNotNull('access_revoked_at')
            ->with('objects')
            ->lazyById(100)
            ->each(function (EvidenceRequest $request) use ($disk, $storage, &$deletedRequestDirs, &$deletedPackages) {
                if ($this->shouldPreserve($request)) {
                    return;
                }
                if ($disk->deleteDirectory('evidence/staging/' . $request->id)) {
                    $deletedRequestDirs++;
                }
                if ($storage->deleteDirectory('evidence/packages/' . $request->id)) {
                    $deletedPackages++;
                }
                foreach ($request->objects as $object) {
                    Storage::disk($object->disk)->delete($object->path);
                }
            });

        return ['staging_requests' => $deletedRequestDirs, 'staging_orphans' => $deletedOrphans, 'packages' => $deletedPackages];
    }

    private function shouldPreserve(EvidenceRequest $request): bool
    {
        return $request->attention_reason === 'deletion_preserved_by_hold'
            || $this->deletions->isHeld($request);
    }
}
