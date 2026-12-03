<?php

namespace App\Jobs\Form;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormTextReplacer;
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
 * Formy — apply one find & replace across many forms.
 *
 * Queued rather than answered inline because the realistic input is a whole
 * workspace: an organisation migrating hundreds of printable forms changes one
 * sentence and expects every form to carry it. Even at a few hundred
 * milliseconds each, that is well past what a request should hold open.
 *
 * Each form is handled independently and in its own right: authorised, read,
 * snapshotted, written. One form that cannot be updated is recorded and the run
 * continues — a partial result the user can see beats a failed run that leaves
 * the workspace half-changed with no report of where it stopped.
 */
class BulkReplaceFormTextJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public $timeout = 900;

    /**
     * Never retried. A retry would re-run the replacement over forms that were
     * already updated, and while the replacement itself is idempotent (the
     * search term is gone after the first pass) the version snapshots are not —
     * a retry would burn a second history slot on every form it touched.
     */
    public $tries = 1;

    /** Forms per database chunk; also the progress reporting interval. */
    private const CHUNK = 50;

    public function __construct(
        public Workspace $workspace,
        public string $jobId,
        public int $userId,
        public string $search,
        public string $replacement,
        public bool $matchCase,
        /** Exact reviewed selection; never resolved again as "all". */
        public array $expectedRevisions,
    ) {
    }

    public function handle(FormTextReplacer $replacer, FormDefinitionOperations $definitions): void
    {
        try {
            $user = User::findOrFail($this->userId);

            $query = $this->workspace->forms()->whereIn('id', array_keys($this->expectedRevisions));

            $total = count($this->expectedRevisions);
            $remaining = $this->expectedRevisions;
            $processed = 0;
            $updated = 0;
            $replacements = 0;
            $skipped = 0;
            $failed = [];

            BulkFormJobStatus::progress($this->jobId, 0, $total);

            $query->chunkById(self::CHUNK, function ($forms) use (
                $user,
                $replacer,
                $definitions,
                $total,
                &$processed,
                &$updated,
                &$replacements,
                &$skipped,
                &$failed,
                &$remaining
            ) {
                foreach ($forms as $form) {
                    $processed++;
                    unset($remaining[$form->id]);

                    try {
                        // Re-checked per form rather than inferred from
                        // workspace ownership: the policy is what decides, and
                        // a long run can outlive the membership that started it.
                        if (Gate::forUser($user)->denies('update', $form)) {
                            $failed[] = $this->failure($form, 'forbidden');

                            continue;
                        }

                        $result = $definitions->locked($user, $form, $this->expectedRevisions[$form->id], function (Form $locked) use ($user, $definitions, $replacer) {
                            $candidate = clone $locked;
                            $count = $replacer->apply($candidate, $this->search, $this->replacement, $this->matchCase);
                            if ($count === 0) {
                                return ['status' => 'no_op', 'replacements' => 0];
                            }
                            $saved = $definitions->replace($user, $locked, $locked->definition_revision, $definitions->editableData($candidate), $this->jobId);

                            return ['status' => $saved['status'], 'replacements' => $count];
                        });
                        if ($result['status'] === 'no_op') {
                            $skipped++;
                            continue;
                        }
                        $updated++;
                        $replacements += $result['replacements'];
                    } catch (FormRevisionException $exception) {
                        $failed[] = $this->failure($form, $exception->errorCode);
                    } catch (Throwable $exception) {
                        Log::warning('Bulk form text replace failed for one form', [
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
                'replacements' => $replacements,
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
        BulkFormJobStatus::fail($this->jobId, trans('messages.form.bulk_replace_failed'));

        Log::error('Bulk form text replace job failed', [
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
