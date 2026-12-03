<?php

namespace App\Jobs\Employees;

use App\Service\Employees\EmployeeStorage;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * A deleted workspace's employee files go with it. The database rows cascade;
 * this removes the stored documents, page images and generated PDFs under the
 * workspace's prefix.
 */
class DeleteEmployeeWorkspaceFiles implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 5;

    public array $backoff = [60, 300, 900];

    public function __construct(public readonly int $workspaceId)
    {
    }

    public function handle(EmployeeStorage $storage): void
    {
        $storage->deleteDirectory($storage->workspacePrefix($this->workspaceId));
    }
}
