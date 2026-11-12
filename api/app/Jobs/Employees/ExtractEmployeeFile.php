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
 * Reads an upload the hire or HR filed into an item themselves: what its
 * pages state and whether that matches the hire (the ID check). The filing
 * itself never changes; a failure just leaves no extracted data.
 */
class ExtractEmployeeFile implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 1;

    public int $timeout = 300;

    public function __construct(public readonly string $fileId)
    {
    }

    public function handle(SmartFiler $filer): void
    {
        $file = EmployeeFile::query()->find($this->fileId);
        if ($file === null) {
            return;
        }

        try {
            $filer->extract($file);
        } catch (Throwable $exception) {
            Log::warning('Employee file extraction failed', ['exception' => $exception::class, 'file_id' => $this->fileId]);
        }
    }
}
