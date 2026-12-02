<?php

namespace App\Jobs\Studio;

use App\Mail\Studio\StudioRunCompletedMail;
use App\Models\Studio\StudioRun;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * "Your Document Studio request is complete", sent to the person who asked
 * for it when they started the run, off the batch's close: a send that fails
 * (the mail provider briefly unavailable) is tried again, waiting longer each
 * time, and never sent twice - the run says when it was (`notified_at`), and
 * one send at a time decides. A run whose failed documents run again is
 * told again when it closes again; a try of the email from before, while it
 * runs, sends nothing (the next close sends its own), and one that was
 * sending as they started marks nothing sent.
 */
class SendStudioRunCompletedMail implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public $tries = 6;

    public $timeout = 60;

    public function __construct(public string $runId)
    {
    }

    /** @return list<int> seconds before each next try */
    public function backoff(): array
    {
        return [30, 120, 600, 1800, 3600];
    }

    public function handle(): void
    {
        $run = StudioRun::find($this->runId);
        if ($run === null || $run->notified_at !== null || $run->status === StudioRun::STATUS_RUNNING) {
            return;
        }
        $user = User::find($run->approved_by ?? $run->created_by);
        if ($user === null) {
            return;
        }

        // A second copy of this job (dispatched twice, or a try that overlaps a
        // slow one) waits for the first, then finds it sent.
        Cache::lock('studio:run-mail:' . $run->id, $this->timeout + 30)->block(10, function () use ($run, $user) {
            $run->refresh();
            if ($run->notified_at !== null || $run->status === StudioRun::STATUS_RUNNING) {
                return;
            }

            // A failure here is the job's: it is tried again, and nothing is marked sent.
            $closedAt = $run->finished_at;
            Mail::to($user)->send(new StudioRunCompletedMail($run, $user));
            // Marked sent for the close it told, only: failed documents run again while it was
            // sending (`retry()` cleared `notified_at`, the run open again) are told when it closes again.
            StudioRun::query()->whereKey($run->id)
                ->whereNull('notified_at')
                ->where('status', '!=', StudioRun::STATUS_RUNNING)
                ->when($closedAt === null, fn ($query) => $query->whereNull('finished_at'), fn ($query) => $query->where('finished_at', $closedAt))
                ->update(['notified_at' => now()]);
        });
    }

    public function failed(Throwable $exception): void
    {
        Log::error('Studio run completion email failed after every try', ['run_id' => $this->runId, 'error' => $exception->getMessage()]);
    }
}
