<?php

namespace App\Service\Forms;

use App\Jobs\Form\ExportFormSubmissionsJob;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use RuntimeException;

class SubmissionExportWorkDirectory
{
    public const OWNER_FILE = '.export-owner.json';
    public const GRACE_SECONDS = 900;

    public function __construct(private ?string $workingRoot = null)
    {
    }

    public function root(): string
    {
        return $this->workingRoot ?? storage_path('app/export-work');
    }

    public function create(?string $jobId = null): string
    {
        if ($jobId !== null && !Str::isUuid($jobId)) {
            throw new RuntimeException('Invalid export job identifier.');
        }
        $root = $this->root();
        if (is_link($root)) {
            throw new RuntimeException('Export work root must not be a symbolic link.');
        }
        File::ensureDirectoryExists($root, 0700, true);
        // Queue workers may have private local disks that the scheduler cannot
        // see. Reclaim their abandoned work on the next export on that worker.
        try {
            $this->cleanExpired(now()->getTimestamp());
        } catch (\Throwable $exception) {
            report($exception);
        }
        $id = (string) Str::uuid();
        $directory = $root . '/' . $id;
        if (!mkdir($directory, 0700)) {
            throw new RuntimeException('Cannot create export work directory.');
        }
        try {
            $owner = json_encode([
                'version' => 1,
                'directory_id' => $id,
                'job_id' => $jobId,
                'created_at' => now()->getTimestamp(),
            ], JSON_THROW_ON_ERROR);
            if (file_put_contents($directory . '/' . self::OWNER_FILE, $owner, LOCK_EX) !== strlen($owner)) {
                throw new RuntimeException('Cannot mark export work ownership.');
            }
        } catch (\Throwable $exception) {
            File::deleteDirectory($directory);
            throw $exception;
        }

        return $directory;
    }

    public function cleanExpired(int $now): int
    {
        $root = $this->root();
        if (is_link($root) || !is_dir($root)) {
            return 0;
        }
        $cutoff = $now - ExportFormSubmissionsJob::TIMEOUT_SECONDS - self::GRACE_SECONDS;
        $deleted = 0;
        foreach (new \FilesystemIterator($root, \FilesystemIterator::SKIP_DOTS) as $entry) {
            if ($entry->isLink() || !$entry->isDir() || !Str::isUuid($entry->getFilename())) {
                continue;
            }
            $directory = $entry->getPathname();
            $marker = $directory . '/' . self::OWNER_FILE;
            if (is_link($marker) || !is_file($marker)) {
                continue;
            }
            $lease = @fopen($marker, 'rb');
            if ($lease === false) {
                continue;
            }
            try {
                // Coordinate the scheduler and concurrent worker-local sweeps.
                if (!flock($lease, LOCK_EX | LOCK_NB)) {
                    continue;
                }
                $opened = fstat($lease);
                $markerStat = @lstat($marker);
                $directoryStat = @lstat($directory);
                if (!$opened || !$markerStat || !$directoryStat
                    || ($markerStat['mode'] & 0170000) !== 0100000
                    || ($directoryStat['mode'] & 0170000) !== 0040000
                    || $opened['ino'] !== $markerStat['ino'] || $opened['dev'] !== $markerStat['dev']) {
                    continue;
                }
                $content = stream_get_contents($lease, 4097);
                if ($content === false || strlen($content) > 4096) {
                    continue;
                }
                $owner = json_decode($content, true);
                if (!is_array($owner) || ($owner['version'] ?? null) !== 1
                    || ($owner['directory_id'] ?? null) !== $entry->getFilename()
                    || !array_key_exists('job_id', $owner)
                    || ($owner['job_id'] !== null && (!is_string($owner['job_id']) || !Str::isUuid($owner['job_id'])))
                    || !is_int($owner['created_at'] ?? null) || $owner['created_at'] < 0) {
                    continue;
                }
                if ($owner['created_at'] >= $cutoff || $directoryStat['mtime'] >= $cutoff || $markerStat['mtime'] >= $cutoff) {
                    continue;
                }
                if ($owner['job_id'] !== null && Cache::has(FormExportService::CACHE_KEY_PREFIX . ':' . $owner['job_id'])) {
                    continue;
                }

                // No FOLLOW_SYMLINKS: unlink any link in the owned tree, never
                // recurse into its target (or a sibling work directory).
                $contents = new \RecursiveIteratorIterator(
                    new \RecursiveDirectoryIterator($directory, \FilesystemIterator::SKIP_DOTS),
                    \RecursiveIteratorIterator::CHILD_FIRST
                );
                foreach ($contents as $child) {
                    if ($child->getPathname() === $marker) {
                        continue;
                    }
                    $removed = $child->isLink() || !$child->isDir()
                        ? unlink($child->getPathname())
                        : rmdir($child->getPathname());
                    if (!$removed) {
                        throw new RuntimeException('Cannot remove abandoned export work.');
                    }
                }
                if (!unlink($marker)) {
                    throw new RuntimeException('Cannot remove abandoned export ownership marker.');
                }
                if (!rmdir($directory)) {
                    throw new RuntimeException('Cannot remove abandoned export directory.');
                }
                $deleted++;
            } finally {
                flock($lease, LOCK_UN);
                fclose($lease);
            }
        }

        return $deleted;
    }
}
