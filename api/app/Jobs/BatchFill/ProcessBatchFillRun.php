<?php

namespace App\Jobs\BatchFill;

use App\Exceptions\BatchFillException;
use App\Exceptions\FormRevisionException;
use App\Exceptions\PlanLimitException;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\BatchFill\BatchFillRun;
use App\Models\BatchFill\BatchFillRunItem;
use App\Models\Forms\Form;
use App\Services\BatchFill\BatchFillChecker;
use App\Services\BatchFill\BatchFillConsequences;
use App\Services\BatchFill\BatchFillItemRef;
use App\Services\BatchFill\BatchFillMessageKinds;
use App\Services\Messaging\WorkspaceInviteCap;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Turns a run's pending rows into responses, one at a time, in list order.
 *
 * One at a time because the running number is taken as each response is
 * written, so writing in order is what makes the numbers follow the list. A
 * slice stops after a few dozen rows or seconds and hands the rest to a fresh
 * job, well inside the worker's timeout: a killed slice is retried, and the
 * pipeline marks each row created inside the transaction that wrote it, so a
 * retry carries on from the first row that has no response yet.
 */
class ProcessBatchFillRun implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 5;

    public int $timeout = 58;

    public function __construct(public int $runId)
    {
    }

    public function middleware(): array
    {
        return [
            (new WithoutOverlapping("batch-fill-run:{$this->runId}"))
                ->releaseAfter(10)
                ->expireAfter(120),
        ];
    }

    public function handle(): void
    {
        $run = BatchFillRun::query()->find($this->runId);
        if ($run === null || !$this->claimable($run)) {
            return;
        }

        $form = Form::query()->find($run->form_id);
        $actor = $run->actor();
        if ($form === null || $form->trashed()) {
            $this->finish($run, BatchFillRun::STATUS_CANCELLED);

            return;
        }
        if ($actor === null) {
            $this->pause($run, BatchFillRun::PAUSE_NOT_ALLOWED);

            return;
        }

        $claimed = BatchFillRun::query()
            ->whereKey($run->id)
            ->where('status', $run->status)
            ->update([
                'status' => BatchFillRun::STATUS_RUNNING,
                'pause_reason' => null,
                'resume_at' => null,
                'started_at' => $run->started_at ?? now(),
                'heartbeat_at' => now(),
                'updated_at' => now(),
            ]);
        if ($claimed !== 1) {
            // Cancelled, or claimed by another slice, since it was read.
            return;
        }
        $run->refresh();

        $switches = BatchFillChecker::switches($run->options ?? []);
        $suppress = array_values(array_keys(array_filter($switches, static fn (bool $on): bool => !$on)));
        $consequences = new BatchFillConsequences($form);

        // On a real queue a slice hands the rest to a fresh job. Run inline
        // (a sync queue, as self-hosted installs default to), there is no
        // worker timeout to stay under and nothing to hand the rest to: the
        // overlap lock this job holds would refuse its own successor.
        $sliced = $this->job !== null && !$this->job instanceof SyncJob;
        $deadline = $sliced ? microtime(true) + (int) config('batch_fill.slice_seconds', 40) : INF;
        $budget = $sliced ? (int) config('batch_fill.slice_rows', 25) : PHP_INT_MAX;

        while ($budget-- > 0 && microtime(true) < $deadline) {
            $run->refresh();
            if ($run->status !== BatchFillRun::STATUS_RUNNING) {
                return;
            }

            $item = $run->items()->where('status', BatchFillRunItem::STATUS_PENDING)->orderBy('position')->first();
            if ($item === null) {
                break;
            }

            if ($switches[BatchFillMessageKinds::RESPONDENT_COPY] && !$this->claimCopySlots($form, $consequences->copySlots((array) ($item->values ?? [])))) {
                $resumeAt = now()->addHour()->startOfHour()->addMinute();
                $this->pause($run, BatchFillRun::PAUSE_INVITE_CAP, $resumeAt);
                if ($sliced) {
                    self::dispatch($run->id)->delay($resumeAt);
                }

                return;
            }

            if (!$this->createOne($run, $form, $actor, $item, $suppress)) {
                return;
            }

            $run->forceFill(['heartbeat_at' => now()])->save();
        }

        $run->refresh();
        if ($run->status !== BatchFillRun::STATUS_RUNNING) {
            return;
        }
        if ($run->items()->where('status', BatchFillRunItem::STATUS_PENDING)->exists()) {
            if ($sliced) {
                self::dispatch($run->id);
            }

            return;
        }

        $this->finish($run, BatchFillRun::STATUS_COMPLETED);
    }

    /**
     * One row through the pipeline. False when the run has to stop here.
     *
     * @param  list<string>  $suppress
     */
    private function createOne(BatchFillRun $run, Form $form, $actor, BatchFillRunItem $item, array $suppress): bool
    {
        $item->forceFill(['attempts' => $item->attempts + 1])->save();

        try {
            StoreFormSubmissionJob::forBatchFill(
                $actor,
                $form,
                (int) $run->form_revision,
                (array) ($item->values ?? []),
                new BatchFillItemRef($run->id, $run->uuid, $item->id, $item->row_key, $suppress),
            )->handle();

            return true;
        } catch (ValidationException $exception) {
            $errors = [];
            foreach ($exception->errors() as $attribute => $messages) {
                $id = explode('.', (string) $attribute)[0];
                $errors[$id] = array_values(array_unique(array_merge($errors[$id] ?? [], $messages)));
            }
            $this->fail($run, $item, $errors);

            return true;
        } catch (FormRevisionException) {
            $this->pause($run, BatchFillRun::PAUSE_FORM_CHANGED);

            return false;
        } catch (PlanLimitException) {
            $this->pause($run, BatchFillRun::PAUSE_PLAN);

            return false;
        } catch (AuthorizationException) {
            $this->pause($run, BatchFillRun::PAUSE_NOT_ALLOWED);

            return false;
        } catch (BatchFillException $exception) {
            return match ($exception->errorCode) {
                // Already written by an earlier attempt: nothing to do.
                'item_not_pending' => true,
                // Stopped under the lock (the owner pressed stop): end here.
                'run_not_running' => false,
                'ineligible' => $this->pause($run, BatchFillRun::PAUSE_FORM_INELIGIBLE),
                'capacity_reached' => $this->stopAtCapacity($run),
                default => $this->failUnexpected($run, $item, $exception),
            };
        } catch (HttpException $exception) {
            if ($exception->getStatusCode() === 403) {
                return $this->pause($run, BatchFillRun::PAUSE_NOT_ALLOWED);
            }

            return $this->failUnexpected($run, $item, $exception);
        } catch (\Throwable $exception) {
            return $this->failUnexpected($run, $item, $exception);
        }
    }

    /**
     * @param  array<string, list<string>>  $errors
     */
    private function fail(BatchFillRun $run, BatchFillRunItem $item, array $errors): void
    {
        $item->refresh();
        if ($item->status !== BatchFillRunItem::STATUS_PENDING) {
            return;
        }
        $item->forceFill([
            'status' => BatchFillRunItem::STATUS_FAILED,
            'errors' => $errors,
            'processed_at' => now(),
        ])->save();
        BatchFillRun::query()->whereKey($run->id)->increment('failed_count');
    }

    /**
     * Something nobody can fix from the tab. Tried once more in a later
     * slice, then reported on the row so the run can finish.
     */
    private function failUnexpected(BatchFillRun $run, BatchFillRunItem $item, \Throwable $exception): bool
    {
        Log::warning('batch_fill.row_failed', [
            'run_id' => $run->id,
            'item_id' => $item->id,
            'exception' => $exception::class,
            'message' => $exception->getMessage(),
        ]);
        report($exception);

        $item->refresh();
        if ($item->status === BatchFillRunItem::STATUS_PENDING && $item->attempts >= 2) {
            $this->fail($run, $item, ['_row' => [trans('messages.batch_fill.unexpected')]]);
        }

        return true;
    }

    /**
     * The form reached its response cap: the rows that did not fit are
     * skipped, with the reason, and the run ends.
     */
    private function stopAtCapacity(BatchFillRun $run): bool
    {
        $run->items()->where('status', BatchFillRunItem::STATUS_PENDING)->update([
            'status' => BatchFillRunItem::STATUS_SKIPPED,
            'errors' => json_encode(['_row' => [trans('messages.batch_fill.capacity_reached')]], JSON_UNESCAPED_UNICODE),
            'processed_at' => now(),
            'updated_at' => now(),
        ]);
        $this->finish($run, BatchFillRun::STATUS_COMPLETED);

        return false;
    }

    private function claimCopySlots(Form $form, int $slots): bool
    {
        if ($slots < 1) {
            return true;
        }
        $cap = WorkspaceInviteCap::make();
        if ($cap->remaining($form->workspace_id) < $slots) {
            return false;
        }
        for ($i = 0; $i < $slots; $i++) {
            if (!$cap->attempt($form->workspace_id)) {
                return false;
            }
        }

        return true;
    }

    private function claimable(BatchFillRun $run): bool
    {
        if (in_array($run->status, [BatchFillRun::STATUS_QUEUED, BatchFillRun::STATUS_RUNNING], true)) {
            return true;
        }

        // Only the hour's allowance resumes by itself, and only once it is due.
        return $run->status === BatchFillRun::STATUS_PAUSED
            && $run->pause_reason === BatchFillRun::PAUSE_INVITE_CAP
            && ($run->resume_at === null || $run->resume_at->lte(now()));
    }

    /**
     * Only a run that is still going is paused or finished here: one the owner
     * stopped in the meantime stays stopped.
     */
    private function pause(BatchFillRun $run, string $reason, $resumeAt = null): bool
    {
        BatchFillRun::query()
            ->whereKey($run->id)
            ->whereIn('status', [BatchFillRun::STATUS_QUEUED, BatchFillRun::STATUS_RUNNING])
            ->update([
                'status' => BatchFillRun::STATUS_PAUSED,
                'pause_reason' => $reason,
                'resume_at' => $resumeAt,
                'heartbeat_at' => now(),
                'updated_at' => now(),
            ]);
        $run->refresh();

        return false;
    }

    private function finish(BatchFillRun $run, string $status): void
    {
        BatchFillRun::query()
            ->whereKey($run->id)
            ->whereIn('status', BatchFillRun::ACTIVE_STATUSES)
            ->update([
                'status' => $status,
                'active_form_id' => null,
                'pause_reason' => null,
                'resume_at' => null,
                'finished_at' => now(),
                'heartbeat_at' => now(),
                'updated_at' => now(),
            ]);
        $run->refresh();
    }
}
