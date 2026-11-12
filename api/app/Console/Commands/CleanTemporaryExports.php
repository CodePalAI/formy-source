<?php

namespace App\Console\Commands;

use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionExportWriter;
use App\Service\Forms\SubmissionExportWorkDirectory;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

class CleanTemporaryExports extends Command
{
    public const IN_FLIGHT_MARGIN_SECONDS = 900;
    public const LEGACY_GRACE_HOURS = 24;

    protected $signature = 'forms:exports-cleanup';

    protected $description = 'Remove expired temporary submission exports without touching submission files';

    public function handle(FormExportService $exportService, SubmissionExportWorkDirectory $workDirectories): int
    {
        $deleted = 0;
        $prefix = rtrim(FormExportService::EXPORT_FILE_PATH, '/');
        $now = now()->getTimestamp();

        try {
            $disk = Storage::disk(config('filesystems.default'));
            // Flysystem's listing remains lazy on local and S3 disks. Only
            // direct children are export artifacts; never recurse into uploads.
            foreach ($disk->getDriver()->listContents($prefix, false) as $file) {
                $path = $file->path();
                if (!$file->isFile() || dirname($path) !== $prefix) {
                    continue;
                }

                $cutoff = $this->expirationCutoff(basename($path), $now, $exportService);
                if ($cutoff === null || ($file->lastModified() ?? $disk->lastModified($path)) >= $cutoff) {
                    continue;
                }

                // A listing may predate a new write at the same legacy path.
                // Recheck its timestamp immediately before removing the object.
                if ($disk->lastModified($path) >= $cutoff) {
                    continue;
                }
                if (!$disk->delete($path)) {
                    throw new RuntimeException('Could not remove an expired temporary export.');
                }
                $deleted++;
            }
            $workDeleted = $workDirectories->cleanExpired($now);
        } catch (Throwable $exception) {
            report($exception);
            $this->error("Temporary export cleanup failed after {$deleted} deletion(s); remaining files were retained.");

            return Command::FAILURE;
        }

        $this->info("Deleted {$deleted} expired temporary export(s).");
        $this->info("Deleted {$workDeleted} abandoned export work directories.");

        return Command::SUCCESS;
    }

    private function expirationCutoff(string $filename, int $now, FormExportService $exportService): ?int
    {
        $extension = pathinfo($filename, PATHINFO_EXTENSION);
        $jobId = pathinfo($filename, PATHINFO_FILENAME);

        if (Str::isUuid($jobId)) {
            if (!in_array($extension, array_column(SubmissionExportWriter::FORMATS, 0), true)
                || Cache::has($exportService->getCacheKey($jobId))) {
                return null;
            }

            return $now - ExportFormSubmissionsJob::TIMEOUT_SECONDS - self::IN_FLIGHT_MARGIN_SECONDS;
        }

        // Legacy CSV URLs were signed directly by storage and have no job ID.
        // Cache absence says nothing about their validity, so retain the full
        // maximum workspace link lifetime plus a day of grace.
        return $extension === 'csv'
            ? $now - (max(ExternalSubmissionFileLinkPolicy::ALLOWED_EXPIRATION_HOURS) + self::LEGACY_GRACE_HOURS) * 3600
            : null;
    }
}
