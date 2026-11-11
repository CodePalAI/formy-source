<?php

namespace App\Jobs\Employees;

use App\Models\Employees\EmployeeFile;
use App\Service\Employees\Files\SmartFiler;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Smart filing of a "everything in one file" upload: proposes a station for
 * each page. A failure leaves the file `failed` with its pages unfiled, for
 * HR to file by hand; nothing about the pages is logged.
 */
class FileEmployeeBundle implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 1;

    public int $timeout = 600;

    public function __construct(public readonly string $fileId)
    {
    }

    public function handle(SmartFiler $filer): void
    {
        $file = EmployeeFile::query()->find($this->fileId);
        if ($file === null || $file->status !== EmployeeFile::STATUS_PROCESSING) {
            return;
        }

        try {
            $filer->fileBundle($file);
        } catch (Throwable $exception) {
            $this->markFailed($exception);
        }
    }

    public function failed(?Throwable $exception = null): void
    {
        $this->markFailed($exception);
    }

    private function markFailed(?Throwable $exception): void
    {
        Log::warning('Employee bundle filing failed', ['exception' => $exception ? $exception::class : null, 'file_id' => $this->fileId]);
        EmployeeFile::query()->whereKey($this->fileId)->where('status', EmployeeFile::STATUS_PROCESSING)
            ->update(['status' => EmployeeFile::STATUS_FAILED, 'updated_at' => now()]);
    }
}
