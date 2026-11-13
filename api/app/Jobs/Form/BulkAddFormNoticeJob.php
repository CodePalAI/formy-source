<?php

namespace App\Jobs\Form;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormNoticeAppender;
use App\Service\Forms\FormDefinitionOperations;
use App\Exceptions\FormRevisionException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Formy — add one standing notice to many forms at once.
 *
 * Shares its shape with {@see BulkReplaceFormTextJob} on purpose: same chunking,
 * same per-form authorisation, same snapshot-before-write ordering, same partial
 * result. The two are the halves of the same migration story — change a sentence
 * that is there, add one that is not — and an operator should not have to learn
 * two different sets of rules about how far a run got before it stopped.
 */
class BulkAddFormNoticeJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public $timeout = 900;

    /**
     * Never retried. The append itself is safe to repeat — a form that already
     * carries the notice is skipped — but the version snapshots are not, and a
     * retry would spend a second history slot on every form it had reached.
     */
    public $tries = 1;

    private const CHUNK = 50;

    public function __construct(
        public Workspace $workspace,
        public string $jobId,
        public int $userId,
        public string $content,
        public string $position,
        /** Exact reviewed selection; never resolved again as "all". */
        public array $expectedRevisions,
    ) {
    }

    public function handle(FormNoticeAppender $appender, FormDefinitionOperations $definitions): void
    {
        try {
            $user = User::findOrFail($this->userId);

            $query = $this->workspace->forms()->whereIn('id', array_keys($this->expectedRevisions));

            $total = count($this->expectedRevisions);
            $remaining = $this->expectedRevisions;
            $processed = 0;
            $updated = 0;
            $skipped = 0;
            $failed = [];

            BulkFormJobStatus::progress($this->jobId, 0, $total);

            $query->chunkById(self::CHUNK, function ($forms) use (
                $user,
                $appender,
                $definitions,
                $total,
                &$processed,
                &$updated,
                &$skipped,
                &$failed,
                &$remaining
            ) {
                foreach ($forms as $form) {
                    $processed++;
                    unset($remaining[$form->id]);

                    try {
                        if (Gate::forUser($user)->denies('update', $form)) {
                            $failed[] = $this->failure($form, 'forbidden');

                            continue;
                        }

                        $status = $definitions->locked($user, $form, $this->expectedRevisions[$form->id], function (Form $locked) use ($user, $definitions, $appender) {
                            if (!$appender->accepts($locked, $this->content)) {
                                return 'no_op';
                            }
                            $candidate = clone $locked;
                            $appender->apply($candidate, $this->content, $this->position);

                            return $definitions->replace(
                                $user, $locked, $locked->definition_revision,
                                $definitions->editableData($candidate), $this->jobId,
                            )['status'];
                        });
                        if ($status === 'no_op') {
                            $skipped++;
                            continue;
                        }
                        $updated++;
                    } catch (FormRevisionException $exception) {
                        $failed[] = $this->failure($form, $exception->errorCode);
                    } catch (Throwable $exception) {
                        Log::warning('Bulk form notice failed for one form', [
                            'form_id' => $form->id,
                            'job_id' => $this->jobId,
                            'error' => $exception->getMessage(),
                        ]);

                        $failed[] = $this->failure($form, 'error');
                    }
                }

                BulkFormJobStatus::progress($this->jobId, $processed, $total);
            });

            foreach (array_keys($remaining) as $id) {
                $failed[] = ['id' => $id, 'title' => null, 'reason' => 'missing'];
                $processed++;
            }

            BulkFormJobStatus::complete($this->jobId, [
                'processed' => $processed,
                'total' => $total,
                'updated' => $updated,
                'skipped' => $skipped,
                'failed' => $failed,
            ]);
        } catch (Throwable $exception) {
            $this->failed($exception);

            throw $exception;
        }
    }

    public function failed(Throwable $exception): void
    {
        BulkFormJobStatus::fail($this->jobId, trans('messages.form.bulk_notice_failed'));

        Log::error('Bulk form notice job failed', [
            'job_id' => $this->jobId,
            'workspace_id' => $this->workspace->id,
            'error' => $exception->getMessage(),
        ]);
    }

    private function failure(Form $form, string $reason): array
    {
        return [
            'id' => $form->id,
            'title' => $form->title,
            'reason' => $reason,
        ];
    }
}
