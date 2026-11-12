<?php

namespace App\Service\Morning;

use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningDocumentIssuance;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * Turns plan-paused work back into issuances — only when a human says so.
 *
 * Nothing here runs on upgrade. A workspace that spent a month downgraded may
 * have hundreds of paused rows, and draining them automatically would emit
 * hundreds of backdated tax documents the customer never asked for. So the
 * only entry point takes an explicit, bounded list of row ids that an admin
 * chose after seeing a summary.
 *
 * Every id is re-validated here rather than trusted: the submission must still
 * exist, the row must still be plan-paused, and it must belong to the form in
 * the URL. Requeueing is a conditional update, so a row someone else already
 * requeued is skipped rather than double-dispatched.
 */
class MorningReprocessor
{
    /**
     * What is waiting, so an admin can decide with numbers in front of them.
     *
     * @return array<string, mixed>
     */
    public function summary(Form $form): array
    {
        $rows = $this->pausedQuery($form);

        return [
            'count' => (clone $rows)->count(),
            'oldest_at' => (clone $rows)->min('morning_document_issuances.created_at'),
            'newest_at' => (clone $rows)->max('morning_document_issuances.created_at'),
            'batch_limit' => $this->batchLimit(),
        ];
    }

    /**
     * @param array<int, int> $issuanceIds
     * @return array<string, mixed>
     */
    public function reprocess(Form $form, array $issuanceIds, User $actor): array
    {
        // Entitlement first: reprocessing is a write path, and a workspace that
        // is still downgraded must not be able to drain its own backlog.
        MorningAvailability::assertAvailable($form->workspace);

        $ids = array_slice(array_values(array_unique(array_map('intval', $issuanceIds))), 0, $this->batchLimit());

        $rows = $this->pausedQuery($form)
            ->whereIn('morning_document_issuances.id', $ids)
            ->get();

        $queued = new Collection();
        $skipped = [];

        foreach ($rows as $row) {
            $integration = $row->formIntegration;

            if (!$integration || $integration->trashed() || $integration->status !== FormIntegration::STATUS_ACTIVE) {
                // Left plan-paused on purpose. Requeueing would reach the
                // job's inactive-integration check and burn a recoverable row
                // down to `failed_safe`, which drops it out of `pausedQuery`
                // for good — a bulk reprocess against a switched-off
                // integration would quietly destroy the whole backlog.
                //
                // Only the status test can fire through `pausedQuery`: its
                // `hasManyThrough` join already excludes trashed integrations,
                // so those rows come back `not_eligible`. The other two are
                // defence in depth for any future caller.
                $skipped[] = ['id' => $row->id, 'reason' => 'integration_inactive'];

                continue;
            }

            if (!$row->submission) {
                // The submission was deleted while paused. There is nothing
                // left to invoice, and inventing a payload from the snapshot
                // would issue a document for data the customer erased.
                $skipped[] = ['id' => $row->id, 'reason' => 'submission_missing'];

                continue;
            }

            if (!$row->requeue()) {
                $skipped[] = ['id' => $row->id, 'reason' => 'already_moved'];

                continue;
            }

            IssueMorningDocumentJob::dispatch($row->id);
            $queued->push($row->id);
        }

        $missing = array_values(array_diff($ids, $rows->pluck('id')->all()));

        foreach ($missing as $id) {
            $skipped[] = ['id' => $id, 'reason' => 'not_eligible'];
        }

        app(MorningTelemetry::class)->record(MorningTelemetry::REPROCESS_REQUESTED, [
            'form_id' => $form->id,
            'actor_id' => $actor->id,
            'queued' => $queued->count(),
            'skipped' => count($skipped),
        ]);

        return [
            'queued' => $queued->all(),
            'queued_count' => $queued->count(),
            'skipped' => $skipped,
            'remaining' => $this->pausedQuery($form)->count(),
        ];
    }

    /**
     * Only plan-paused rows are eligible. `uncertain` and `succeeded` are
     * excluded structurally rather than by a caller remembering to.
     */
    private function pausedQuery(Form $form)
    {
        return $form->morningIssuances()
            ->with(['submission', 'formIntegration'])
            ->where('morning_document_issuances.state', MorningDocumentIssuance::STATE_SKIPPED_PLAN);
    }

    private function batchLimit(): int
    {
        return max(1, (int) config('morning.reprocess.batch_limit', 50));
    }
}
