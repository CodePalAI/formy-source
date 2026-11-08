<?php

namespace App\Console\Commands;

use App\Services\Messaging\Welcome\WelcomeRunner;
use Illuminate\Console\Command;

/**
 * Send the WhatsApp welcomes that are due.
 *
 * Every minute, so a welcome lands while the person is still setting up. Each
 * row is claimed with a conditional update before anything is sent, so an
 * overlapping run can never send one twice; the scheduler's mutex is only a
 * courtesy. Runs with nothing to do when the welcome is off.
 */
class SendWhatsappWelcomes extends Command
{
    protected $signature = 'formy:whatsapp:send-welcomes {--limit=50 : Most rows to process in one run}';

    protected $description = 'Send the WhatsApp welcomes that are due';

    public function handle(WelcomeRunner $runner): int
    {
        $limit = max(1, min(500, (int) $this->option('limit')));
        $outcomes = $runner->run($limit);

        if ($outcomes !== []) {
            ksort($outcomes);
            $this->line(collect($outcomes)->map(fn (int $count, string $outcome) => "{$outcome}: {$count}")->implode(', '));
        }

        return self::SUCCESS;
    }
}
