<?php

namespace App\Services\BatchFill;

use App\Exceptions\BatchFillException;
use App\Jobs\BatchFill\ProcessBatchFillRun;
use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRun;
use App\Models\BatchFill\BatchFillRunItem;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Forms\FormRevision;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Starting, retrying and stopping runs. The rows themselves are written by
 * ProcessBatchFillRun, one at a time, in list order.
 */
final class BatchFillRunService
{
    public function __construct(private readonly BatchFillEligibility $eligibility)
    {
    }

    /**
     * Start a run for the rows the owner confirmed.
     *
     * Idempotent on the client's key: the same confirmation posted twice, by
     * a double click, a retry or a reload, returns the run the first one made.
     * The second element of the result says whether this call created it.
     *
     * @param  array<string, mixed>  $input
     * @return array{0: BatchFillRun, 1: bool}
     */
    public function create(User $actor, Form $form, array $input): array
    {
        Gate::forUser($actor)->authorize('update', $form);

        $key = $input['idempotency_key'] ?? null;
        if (!is_string($key) || !Str::isUuid($key)) {
            throw ValidationException::withMessages(['idempotency_key' => trans('messages.batch_fill.rows_invalid')]);
        }
        $key = strtolower($key);

        if ($existing = $this->byKey($form, $key)) {
            return [$existing, false];
        }

        BatchFillEligibility::assertAvailable($form->workspace);
        $blockers = $this->eligibility->blockers($form);
        if ($blockers !== []) {
            throw BatchFillException::ineligible($blockers);
        }

        $list = BatchFillList::query()->where('form_id', $form->id)->first();
        if ($list === null || (int) ($input['list_version'] ?? -1) !== $list->version) {
            throw BatchFillException::listConflict($list, null);
        }

        FormRevision::check($form, FormRevision::parse($input['form_revision'] ?? null));

        $composer = new BatchFillComposer($form, $list);
        $shared = $composer->shared($input['shared_values'] ?? []);
        $rows = $composer->rows($input['rows'] ?? null, $shared['values']);
        if ($shared['errors'] !== [] || array_filter($rows, static fn (array $row): bool => $row['errors'] !== []) !== []) {
            throw new BatchFillException('check_first', 422);
        }

        $capacity = $this->eligibility->capacity($form);
        if ($capacity['remaining'] !== null && $capacity['remaining'] < count($rows)) {
            throw new BatchFillException('capacity_exceeded', 422, ['capacity' => $capacity]);
        }

        $switches = BatchFillChecker::switches($input['options'] ?? []);
        $consequences = (new BatchFillConsequences($form))->describe($rows, $switches);
        if ($consequences['morning'] !== null && !filter_var($input['acknowledge_morning'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
            throw new BatchFillException('morning_acknowledgement_required', 422);
        }

        try {
            $run = DB::transaction(function () use ($actor, $form, $list, $key, $rows, $shared, $switches, $consequences): BatchFillRun {
                $run = BatchFillRun::create([
                    'uuid' => (string) Str::uuid(),
                    'workspace_id' => $form->workspace_id,
                    'form_id' => $form->id,
                    'list_id' => $list->id,
                    'active_form_id' => $form->id,
                    'idempotency_key' => $key,
                    'form_revision' => (int) $form->definition_revision,
                    'status' => BatchFillRun::STATUS_QUEUED,
                    'shared_values' => $shared['values'],
                    'options' => [
                        'messages' => $switches,
                        'morning_acknowledged' => $consequences['morning'] !== null,
                    ],
                    'total' => count($rows),
                    'created_by' => $actor->id,
                ]);

                $now = now();
                $items = [];
                foreach (array_values($rows) as $position => $row) {
                    $items[] = [
                        'run_id' => $run->id,
                        'position' => $position,
                        'row_key' => $row['key'],
                        'values' => json_encode((object) $row['answers'], JSON_UNESCAPED_UNICODE),
                        'overridden' => $row['overridden'] === [] ? null : json_encode($row['overridden']),
                        'status' => BatchFillRunItem::STATUS_PENDING,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                }
                foreach (array_chunk($items, 200) as $chunk) {
                    BatchFillRunItem::query()->insert($chunk);
                }

                return $run;
            });
        } catch (QueryException $exception) {
            // Two confirmations racing: the same key finds the run the other
            // made; a different key finds the run that is already going.
            if ($existing = $this->byKey($form, $key)) {
                return [$existing, false];
            }
            if ($active = $this->active($form)) {
                throw BatchFillException::activeRun($active);
            }

            throw $exception;
        }

        ProcessBatchFillRun::dispatch($run->id);

        return [$run, true];
    }

    /**
     * Try failed rows again, optionally with corrected values for each.
     *
     * @param  mixed  $items  [{id, overrides}]
     */
    public function retry(User $actor, BatchFillRun $run, mixed $items): BatchFillRun
    {
        $form = $run->form;
        Gate::forUser($actor)->authorize('update', $form);
        BatchFillEligibility::assertAvailable($form->workspace);

        $requested = [];
        foreach (is_array($items) ? $items : [] as $entry) {
            if (is_array($entry) && is_numeric($entry['id'] ?? null)) {
                $requested[(int) $entry['id']] = is_array($entry['overrides'] ?? null) ? $entry['overrides'] : [];
            }
        }

        $fields = BatchFillFields::writable($form);

        DB::transaction(function () use ($actor, $run, $form, $requested, $fields): void {
            $run = BatchFillRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();

            $query = $run->items()->where('status', BatchFillRunItem::STATUS_FAILED);
            if ($requested !== []) {
                $query->whereIn('id', array_keys($requested));
            }
            $failed = $query->lockForUpdate()->get();
            if ($failed->isEmpty()) {
                throw new BatchFillException('nothing_to_retry', 422);
            }

            foreach ($failed as $item) {
                $values = (array) ($item->values ?? []);
                $overridden = (array) ($item->overridden ?? []);
                foreach ($requested[$item->id] ?? [] as $id => $value) {
                    if (!is_string($id) || !isset($fields[$id])) {
                        continue;
                    }
                    $result = BatchFillCellNormalizer::normalize($fields[$id], $value);
                    if (!$result['ok']) {
                        throw ValidationException::withMessages([
                            "items.{$item->id}.$id" => trans('messages.batch_fill.cell.' . $result['reason']),
                        ]);
                    }
                    if ($result['empty']) {
                        unset($values[$id]);
                    } else {
                        $values[$id] = $result['value'];
                    }
                    $overridden[] = $id;
                }
                $item->forceFill([
                    'values' => $values,
                    'overridden' => array_values(array_unique($overridden)) ?: null,
                    'status' => BatchFillRunItem::STATUS_PENDING,
                    'errors' => null,
                    'attempts' => 0,
                ])->save();
            }

            $run->forceFill(['acting_user_id' => self::actingUserId($actor, $run)]);
            $this->reopen($run, $form, $failed->count());
        });

        ProcessBatchFillRun::dispatch($run->id);

        return $run->fresh();
    }

    /**
     * Continue a paused run. A run paused because the form changed is
     * continued against the definition the owner has just re-checked.
     */
    public function resume(User $actor, BatchFillRun $run, mixed $formRevision): BatchFillRun
    {
        $form = $run->form;
        Gate::forUser($actor)->authorize('update', $form);
        BatchFillEligibility::assertAvailable($form->workspace);

        DB::transaction(function () use ($actor, $run, $form, $formRevision): void {
            $run = BatchFillRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->status !== BatchFillRun::STATUS_PAUSED) {
                throw new BatchFillException('not_paused', 409);
            }
            $revision = FormRevision::parse($formRevision);
            FormRevision::check($form, $revision);
            $run->forceFill([
                'status' => BatchFillRun::STATUS_QUEUED,
                'pause_reason' => null,
                'resume_at' => null,
                'form_revision' => (int) $form->definition_revision,
                'acting_user_id' => self::actingUserId($actor, $run),
            ])->save();
        });

        ProcessBatchFillRun::dispatch($run->id);

        return $run->fresh();
    }

    /**
     * Stop a run. Rows already created stay created; the rest are skipped.
     */
    public function cancel(User $actor, BatchFillRun $run): BatchFillRun
    {
        Gate::forUser($actor)->authorize('update', $run->form);

        DB::transaction(function () use ($run): void {
            $run = BatchFillRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
            if (!$run->isActive()) {
                return;
            }
            $run->items()->where('status', BatchFillRunItem::STATUS_PENDING)->update([
                'status' => BatchFillRunItem::STATUS_SKIPPED,
                'updated_at' => now(),
            ]);
            $run->forceFill([
                'status' => BatchFillRun::STATUS_CANCELLED,
                'active_form_id' => null,
                'pause_reason' => null,
                'resume_at' => null,
                'finished_at' => now(),
            ])->save();
        });

        return $run->fresh();
    }

    /**
     * Whoever continues or retries a run creates its rows from then on: they
     * have just been authorized for it, and the run's creator may no longer
     * be (a run paused because its creator lost access is continued by
     * someone who has it).
     */
    private static function actingUserId(User $actor, BatchFillRun $run): ?int
    {
        return $actor->id === $run->created_by ? null : $actor->id;
    }

    public function active(Form $form): ?BatchFillRun
    {
        return BatchFillRun::query()
            ->where('form_id', $form->id)
            ->whereIn('status', BatchFillRun::ACTIVE_STATUSES)
            ->latest('id')
            ->first();
    }

    private function byKey(Form $form, string $key): ?BatchFillRun
    {
        return BatchFillRun::query()
            ->where('form_id', $form->id)
            ->where('idempotency_key', $key)
            ->first();
    }

    /**
     * A finished run being given more work becomes the form's active run
     * again, which it can only be if no other run is.
     */
    private function reopen(BatchFillRun $run, Form $form, int $failedCount): void
    {
        if (!$run->isActive()) {
            $active = $this->active($form);
            if ($active !== null && $active->id !== $run->id) {
                throw BatchFillException::activeRun($active);
            }
        }

        $run->forceFill([
            'status' => $run->status === BatchFillRun::STATUS_RUNNING ? BatchFillRun::STATUS_RUNNING : BatchFillRun::STATUS_QUEUED,
            'active_form_id' => $form->id,
            'failed_count' => max(0, $run->failed_count - $failedCount),
            'pause_reason' => null,
            'resume_at' => null,
            'finished_at' => null,
        ])->save();
    }
}
