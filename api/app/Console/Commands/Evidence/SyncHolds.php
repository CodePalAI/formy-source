<?php

namespace App\Console\Commands\Evidence;

use App\Services\Evidence\Holds\HoldRegistry;
use Illuminate\Console\Command;

class SyncHolds extends Command
{
    protected $signature = 'evidence:sync-holds';
    protected $description = 'Synchronize evidence legal holds from the plane';

    public function handle(HoldRegistry $holds): int
    {
        $count = $holds->sync();
        $this->info("Synced {$count} evidence holds.");

        return self::SUCCESS;
    }
}
