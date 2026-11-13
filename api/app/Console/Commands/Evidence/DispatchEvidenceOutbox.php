<?php

namespace App\Console\Commands\Evidence;

use App\Services\Evidence\Outbox\OutboxDispatcher;
use Illuminate\Console\Command;

final class DispatchEvidenceOutbox extends Command
{
    protected $signature = 'evidence:dispatch-outbox {--limit=100}';

    protected $description = 'Dispatch due protected evidence outbox messages.';

    public function handle(OutboxDispatcher $dispatcher): int
    {
        $count = $dispatcher->dispatchDue((int) $this->option('limit'));
        $this->info("Dispatched {$count} evidence outbox messages.");

        return self::SUCCESS;
    }
}
