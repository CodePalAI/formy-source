<?php

namespace App\Console\Commands;

use App\Service\Activity\PageActivity;
use Illuminate\Console\Command;

class PrunePageActivity extends Command
{
    protected $signature = 'activity:prune-pages';
    protected $description = 'Erase signed-in page history older than ' . PageActivity::RETENTION_DAYS . ' days';

    public function handle(PageActivity $activity): int
    {
        $this->line('Deleted ' . $activity->prune() . ' page row(s).');

        return self::SUCCESS;
    }
}
