<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioWatchdog;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Throwable;

/**
 * Every minute: grade red the documents whose worker died, and close the
 * runs, previews and plans that would otherwise wait forever. See
 * {@see StudioWatchdog}. It also logs how many jobs wait on the documents
 * queue ("DocumentsQueueDepth 12", the number in the text for the dashboard's
 * metric filter) and, when one is set, on the priority queue.
 */
class StudioWatchdogCommand extends Command
{
    protected $signature = 'studio:watchdog';

    protected $description = 'Close Document Studio runs, previews and plans whose worker stopped reporting.';

    public function handle(StudioWatchdog $watchdog): int
    {
        $this->logDepth('DocumentsQueueDepth', (string) config('studio.queue', 'documents'));
        if (($priority = config('studio.priority_queue')) && $priority !== config('studio.queue', 'documents')) {
            $this->logDepth('DocumentsPriorityQueueDepth', (string) $priority);
        }

        $result = $watchdog->sweep();

        if (array_sum($result) > 0) {
            $this->info(sprintf(
                'Timed out %d document(s); closed %d run(s), %d preview(s), %d plan(s).',
                $result['reaped'],
                $result['finalized'],
                $result['previews'],
                $result['plans'],
            ));
        }

        return self::SUCCESS;
    }

    private function logDepth(string $metric, string $queue): void
    {
        try {
            Log::info($metric . ' ' . Queue::size($queue));
        } catch (Throwable $exception) {
            Log::warning('Studio queue depth unavailable', ['queue' => $queue, 'error' => $exception->getMessage()]);
        }
    }
}
