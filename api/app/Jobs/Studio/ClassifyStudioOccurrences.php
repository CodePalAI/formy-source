<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\AttributesStudioAiUsage;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioOccurrences;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Ask the model about every occurrence of a run that needs judgment, after
 * the plan is already on screen. Failures leave the occurrences kept and
 * flagged rather than guessed.
 *
 * A large selection is classified in passes of a few dozen batches, each
 * pass queueing the next, so no single job comes near its timeout. A pass
 * whose run was re-indexed meanwhile (see {@see self::start()}) stops: the
 * newer pass owns the run.
 */
class ClassifyStudioOccurrences implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 290;

    public $tries = 1;

    /**
     * @param  array{batches?: int, classified?: int, failed?: int}  $tally  totals of the passes before this one
     */
    public function __construct(public string $runId, public ?string $token = null, public array $tally = [])
    {
        $this->onQueue(config('studio.priority_queue') ?: config('studio.queue', 'documents'));
    }

    /** Begin classifying a freshly indexed run, superseding any pass still going. */
    public static function start(string $runId): void
    {
        $token = bin2hex(random_bytes(8));
        Cache::put(self::tokenKey($runId), $token, now()->addHours(6));

        self::dispatch($runId, $token);
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate(), new AttributesStudioAiUsage()];
    }

    public function handle(StudioOccurrences $occurrences): void
    {
        $run = StudioRun::find($this->runId);

        if ($run === null || ! is_array($run->plan) || $this->superseded()) {
            return;
        }

        $result = $occurrences->classify($run, $run->plan, (int) config('studio.disambiguation.batches_per_job', 12));
        $tally = [
            'batches' => ($this->tally['batches'] ?? 0) + $result['batches'],
            'classified' => ($this->tally['classified'] ?? 0) + $result['classified'],
            'failed' => ($this->tally['failed'] ?? 0) + $result['failed'],
        ];

        if ($this->superseded()) {
            return;
        }

        $run->refresh();
        $trace = $run->llm_trace ?? [];
        $trace['disambiguation'] = array_merge($trace['disambiguation'] ?? [], $result['trace']);

        if ($result['remaining'] > 0) {
            // Saving also tells the watchdog the pass is alive.
            $run->forceFill(['llm_trace' => $trace])->save();
            self::dispatch($this->runId, $this->token, $tally);

            return;
        }

        $run->forceFill([
            'occurrences_status' => $tally['failed'] > 0 && $tally['classified'] === 0 && $tally['batches'] > 0 ? 'failed' : 'ready',
            'llm_trace' => $trace,
        ])->save();
    }

    public function failed(Throwable $exception): void
    {
        if (! $this->superseded()) {
            StudioRun::query()->whereKey($this->runId)->update(['occurrences_status' => 'failed']);
        }
    }

    private function superseded(): bool
    {
        if ($this->token === null) {
            return false;
        }

        $current = Cache::get(self::tokenKey($this->runId));

        return is_string($current) && $current !== $this->token;
    }

    private static function tokenKey(string $runId): string
    {
        return 'studio:classify:' . $runId;
    }
}
