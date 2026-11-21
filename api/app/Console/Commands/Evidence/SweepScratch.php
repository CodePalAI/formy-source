<?php

namespace App\Console\Commands\Evidence;

use App\Services\Evidence\Retention\ScratchSweeper;
use Illuminate\Console\Command;

class SweepScratch extends Command
{
    protected $signature = 'evidence:sweep-scratch';
    protected $description = 'Delete expired protected-evidence scratch files';

    public function handle(ScratchSweeper $sweeper): int
    {
        $counts = $sweeper->sweep();
        $this->info('Deleted staging_requests=' . $counts['staging_requests'] . ' staging_orphans=' . $counts['staging_orphans'] . ' packages=' . $counts['packages']);

        return self::SUCCESS;
    }
}
