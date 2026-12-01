<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Services\Evidence\Retention\EvidenceDeletion;
use App\Services\Evidence\Support\EvidenceActor;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\LazyCollection;
use RuntimeException;
use Throwable;

final class DeleteFormSubmission
{
    public function __construct(
        private readonly FormSummaryService $summaryService,
        private readonly SubmissionRetentionExemptions $exemptions,
        private readonly FormDefinitionOperations $forms,
        private readonly EvidenceDeletion $evidenceDeletion,
    ) {
    }

    /** @param array<int, int> $expectedRevisions */
    public function deleteReviewed(User $actor, Form $target, int $expectedFormRevision, array $expectedRevisions): array
    {
        Gate::forUser($actor)->authorize('delete', $target);
        if ($expectedRevisions === [] || count($expectedRevisions) > SubmissionRevision::MAX_SELECTION) {
            throw new \App\Exceptions\SubmissionRevisionException('submission_revision_invalid', 422);
        }
        foreach ($expectedRevisions as $id => $revision) {
            SubmissionRevision::parse($id);
            SubmissionRevision::parse($revision);
        }
        ksort($expectedRevisions, SORT_NUMERIC);
        $ids = $this->forms->locked($actor, $target, $expectedFormRevision, function (Form $form) use ($actor, $expectedRevisions) {
            Gate::forUser($actor)->authorize('delete', $form);
            $rows = $form->submissions()->whereKey(array_keys($expectedRevisions))
                ->orderBy('id')->lockForUpdate()->get();
            abort_unless($rows->count() === count($expectedRevisions), 404);
            foreach ($rows as $row) {
                SubmissionRevision::check($row, $expectedRevisions[$row->id]);
            }
            $evidenceActor = EvidenceActor::fromUser($actor, 'owner');
            foreach ($rows as $row) {
                $this->deleteRow($row->setRelation('form', $form), $evidenceActor, 'customer_deletion');
            }

            return $rows->modelKeys();
        }, ability: 'delete');
        $this->invalidateCachesSafely($target);

        return $ids;
    }

    /** The timer always re-reads its configured window and exemptions under roots. */
    public function purgeExpired(Form $target, iterable $submissionIds, CarbonInterface $reference): int
    {
        $deleted = 0;
        $selection = LazyCollection::make(function () use ($submissionIds) {
            yield from $submissionIds;
        });
        foreach ($selection->chunk(100) as $ids) {
            $deleted += DB::transaction(function () use ($target, $ids, $reference): int {
                $workspace = Workspace::whereKey($target->workspace_id)->lockForUpdate()->first();
                $form = Form::whereKey($target->id)->where('workspace_id', $target->workspace_id)->lockForUpdate()->first();
                if ($workspace === null || $form === null) {
                    return 0;
                }
                $form->setRelation('workspace', $workspace);
                $cutoff = app(SubmissionRetentionService::class)->cutoff($form, $reference);
                if ($cutoff === null) {
                    return 0;
                }
                $rows = $form->submissions()->whereKey($ids->all())->where('updated_at', '<=', $cutoff)
                    ->orderBy('id')->lockForUpdate()->get();
                $count = 0;
                foreach ($rows as $row) {
                    $row->setRelation('form', $form);
                    if (!$this->exemptions->isProtected($row)) {
                        $this->deleteRow($row, EvidenceActor::system('retention'), 'retention');
                        $count++;
                    }
                }

                return $count;
            });
        }
        if ($deleted > 0) {
            $this->invalidateCachesSafely($target);
        }

        return $deleted;
    }

    /**
     * "שמירה והמשך אחר כך": drafts that exist only because a respondent saved
     * them to continue later, whose links have all run out. Each row is
     * checked again under the form's lock: still partial, still idle, and no
     * link reopened or re-sent in the meantime.
     *
     * @param  array<int, int>  $submissionIds
     */
    public function purgeAbandonedDrafts(Form $target, array $submissionIds, CarbonInterface $idleBefore): int
    {
        $deleted = 0;
        foreach (array_chunk($submissionIds, 100) as $ids) {
            $deleted += DB::transaction(function () use ($target, $ids, $idleBefore): int {
                $workspace = Workspace::whereKey($target->workspace_id)->lockForUpdate()->first();
                $form = Form::whereKey($target->id)->where('workspace_id', $target->workspace_id)->lockForUpdate()->first();
                if ($workspace === null || $form === null) {
                    return 0;
                }
                $form->setRelation('workspace', $workspace);
                $rows = $form->submissions()->whereKey($ids)
                    ->where('status', FormSubmission::STATUS_PARTIAL)
                    ->where('updated_at', '<=', $idleBefore)
                    ->whereDoesntHave('resumeLinks', fn ($links) => $links->live())
                    ->orderBy('id')->lockForUpdate()->get();
                $count = 0;
                foreach ($rows as $row) {
                    $row->setRelation('form', $form);
                    if (!$this->exemptions->isProtected($row)) {
                        $this->deleteRow($row, EvidenceActor::system('save-for-later'), 'retention');
                        $count++;
                    }
                }

                return $count;
            });
        }
        if ($deleted > 0) {
            $this->invalidateCachesSafely($target);
        }

        return $deleted;
    }

    public function deleteForFormRemoval(Form $form): int
    {
        if (!$form->isForceDeleting() || $form->getConnection()->transactionLevel() === 0) {
            throw new \LogicException('Response cascade requires the native permanent form-removal transaction.');
        }
        $deleted = 0;
        $evidenceActor = EvidenceActor::currentOwnerOr('form-deletion');
        $form->submissions()->orderBy('id')->lockForUpdate()->chunkById(100, function ($rows) use ($form, $evidenceActor, &$deleted): void {
            foreach ($rows as $row) {
                $this->deleteRow($row->setRelation('form', $form), $evidenceActor, 'customer_deletion');
                $deleted++;
            }
        });
        if ($deleted > 0) {
            $this->invalidateCachesSafely($form);
        }

        return $deleted;
    }

    /**
     * Protected evidence is revoked in the caller's transaction, so a
     * cancelled deletion leaves it reachable and a completed one never leaves
     * a live copy link behind.
     */
    private function deleteRow(FormSubmission $submission, array $evidenceActor, string $reasonCode): void
    {
        $evidenceRequest = $submission->evidenceRequest;
        if ($evidenceRequest !== null) {
            $this->evidenceDeletion->revoke($evidenceRequest, $evidenceActor, $reasonCode);
        }
        if (!$submission->delete()) {
            throw new RuntimeException("Unable to delete form submission {$submission->id}.");
        }
        $submission->storedFiles()->delete();
    }

    private function invalidateCachesSafely(Form $form): void
    {
        try {
            $form->forget('submissions_count');
            $form->workspace?->forget('submissions_count');
            $this->summaryService->clearFormSummaryCache($form);
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
