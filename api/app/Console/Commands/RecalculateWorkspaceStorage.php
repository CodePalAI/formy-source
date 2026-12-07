<?php

namespace App\Console\Commands;

use App\Models\Workspace;
use App\Service\Storage\WorkspaceStorageService;
use Illuminate\Console\Command;

/**
 * Rebuilds the per-workspace storage counter (`storage_used_bytes`) from the
 * authoritative on-disk submission files. Use this to repair drift caused by
 * out-of-band file changes (e.g. a submission field cleared on edit without
 * deleting the old file). Safe to re-run; it overwrites the counter with the
 * freshly summed total.
 */
class RecalculateWorkspaceStorage extends Command
{
    protected $signature = 'storage:recalculate {workspace? : Workspace id; omit to process every workspace}';

    protected $description = 'Recompute workspace storage_used_bytes from on-disk submission files (drift repair)';

    public function handle(): int
    {
        $query = Workspace::query();
        if ($workspaceId = $this->argument('workspace')) {
            $query->whereKey($workspaceId);
        }

        $count = 0;
        $query->chunkById(100, function ($workspaces) use (&$count) {
            foreach ($workspaces as $workspace) {
                $total = WorkspaceStorageService::recalculate($workspace);
                $this->line("Workspace {$workspace->id}: {$total} bytes");
                $count++;
            }
        });

        $this->info("Recalculated storage for {$count} workspace(s).");

        return self::SUCCESS;
    }
}
