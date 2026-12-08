<?php

namespace App\Jobs\Form;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\BulkFormReverter;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Formy — undo a bulk change across many forms.
 *
 * Queued for the same reason the change itself was: the run being reversed can
 * span an entire workspace, and restoring hundreds of forms is not work a
 * request can hold open.
 */
class RevertBulkFormChangeJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public $timeout = 900;

    /**
     * Never retried. The reverter deletes each snapshot as it restores it, so a
     * retry would find only the forms the first attempt had not reached — a
     * partial second pass reported as a whole one.
     */
    public $tries = 1;

    public function __construct(
        public Workspace $workspace,
        public string $jobId,
        public int $userId,
        /** The run being undone. */
        public string $batchId,
        public array $expectedRevisions,
    ) {
    }

    public function handle(BulkFormReverter $reverter): void
    {
        try {
            $user = User::findOrFail($this->userId);

            BulkFormJobStatus::progress($this->jobId, 0, $reverter->pending($this->workspace, $this->batchId));

            $result = $reverter->revert(
                $this->workspace,
                $this->batchId,
                $user,
                $this->expectedRevisions,
                fn (int $processed, int $total) => BulkFormJobStatus::progress($this->jobId, $processed, $total)
            );

            BulkFormJobStatus::complete($this->jobId, $result);
        } catch (Throwable $exception) {
            $this->failed($exception);

            throw $exception;
        }
    }

    public function failed(Throwable $exception): void
    {
        BulkFormJobStatus::fail($this->jobId, trans('messages.form.bulk_undo_failed'));

        Log::error('Bulk form revert job failed', [
            'job_id' => $this->jobId,
            'batch_id' => $this->batchId,
            'workspace_id' => $this->workspace->id,
            'error' => $exception->getMessage(),
        ]);
    }
}
