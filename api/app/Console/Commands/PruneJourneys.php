<?php

namespace App\Console\Commands;

use App\Service\Journey\JourneyRetention;
use Illuminate\Console\Command;

class PruneJourneys extends Command
{
    protected $signature = 'journey:prune {--dry-run : Count eligible records without deleting them}';
    protected $description = 'Erase journey history older than 90 days and retry private blob deletions';

    public function handle(JourneyRetention $retention): int
    {
        if ($this->option('dry-run')) {
            foreach ($retention->preview() as $kind => $count) {
                $this->line($kind . ': ' . $count);
            }

            return self::SUCCESS;
        }
        $retention->prune();

        return self::SUCCESS;
    }
}
