<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Forms\SubmissionFileObject;
use App\Service\Forms\SubmissionFileDeletionKind;
use Illuminate\Support\Facades\DB;
use JsonException;

final class SubmissionFileErasure
{
    public function __construct(private readonly SubmissionFileAccounting $accounting)
    {
    }

    /** Existing response-deletion transaction records intent, never dispatches or opens storage. */
    public function recordForSubmissionDeletion(FormSubmission $submission): void
    {
        SubmissionFileObject::where('adopted_submission_id', $submission->id)
            ->where('form_id', $submission->form_id)->where('state', SubmissionFileState::Adopted)
            ->orderBy('id')->each(function (SubmissionFileObject $object): void {
                if (DB::transactionLevel() < 1) {
                    throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
                }
                $deletion = FormSubmissionFileDeletion::firstOrNew([
                    'inventory_id' => $object->id, 'inventory_generation' => $object->generation,
                ]);
                if ($deletion->exists) {
                    $this->assertDescriptor($object, $deletion);

                    return;
                }
                if (!$deletion->forceFill([
                    'kind' => SubmissionFileDeletionKind::Inventory, 'disk' => $object->disk,
                    'path' => $object->path, 'workspace_id' => $object->workspace_id,
                    'next_attempt_at' => now(), 'inventory_cleanup_due_at' => now()->addSeconds($object->cleanup_seconds),
                ])->save()) {
                    throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
                }
            });
    }

    public function execute(int $deletionId): void
    {
        SubmissionFileStripes::assertEntry();
        $deletion = FormSubmissionFileDeletion::find($deletionId);
        if ($deletion === null) {
            return;
        }
        $object = SubmissionFileObject::find($deletion->inventory_id)
            ?? throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        $this->assertDescriptor($object, $deletion);
        $store = new SubmissionFileLocalStore(SubmissionFileConfiguration::backend());
        SubmissionFileStripes::run($store, [$object->id], function (SubmissionFileStripes $stripes) use ($object, $deletionId, $store): void {
            $erase = $this->accounting->maintenance([$object->id], $store->binding, $stripes, function (SubmissionFileBudgetSession $budget) use ($object, $deletionId): bool {
                $locked = $budget->object($object->id, $object->generation);
                $deletion = FormSubmissionFileDeletion::whereKey($deletionId)->lockForUpdate()->first();
                if ($deletion === null) {
                    return false;
                }
                $budget->assertDeletion($locked, $deletion);
                if ($locked->state === SubmissionFileState::Erased) {
                    throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
                }
                if ($locked->state !== SubmissionFileState::CleanupPending
                    && $locked->state !== SubmissionFileState::Adopted && $locked->expires_at->isFuture()) {
                    if (!$deletion->forceFill(['next_attempt_at' => $locked->expires_at])->save()) {
                        throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
                    }

                    return false;
                }
                if ($locked->adopted_submission_id !== null) {
                    $this->assertUnreferenced($locked);
                }
                $budget->markErasing($locked);

                return true;
            });
            if ($erase) {
                $this->eraseAndRelease($object->id, $object->generation, $stripes, $store);
            }
        });
    }

    /** Failed preparation retains its reservation until the same positive erasure proof. */
    public function abandon(
        string $id,
        string $generation,
        SubmissionFileStripes $stripes,
        SubmissionFileLocalStore $store,
    ): void {
        SubmissionFileStripes::assertOutside();
        $stripes->assertHeld($id);
        $this->accounting->maintenance([$id], $store->binding, $stripes, function (SubmissionFileBudgetSession $budget) use ($id, $generation): void {
            $object = $budget->object($id, $generation);
            if ($object->adopted_submission_id !== null || $object->state === SubmissionFileState::Erased) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
            }
            $budget->markErasing($object);
        });
        $this->eraseAndRelease($id, $generation, $stripes, $store);
    }

    private function eraseAndRelease(
        string $id,
        string $generation,
        SubmissionFileStripes $stripes,
        SubmissionFileLocalStore $store,
    ): void {
        $stripes->outsideRoots(fn () => $store->erase($stripes, $id, $generation));
        $this->accounting->maintenance([$id], $store->binding, $stripes, function (SubmissionFileBudgetSession $budget) use ($id, $generation): void {
            $object = $budget->object($id, $generation);
            $deletion = FormSubmissionFileDeletion::where('inventory_id', $id)->where('inventory_generation', $generation)
                ->lockForUpdate()->firstOrFail();
            $budget->releaseErased($object, $deletion);
            FormSubmissionFile::where('disk', $object->disk)->where('path', $object->path)->delete();
        });
    }

    private function assertUnreferenced(SubmissionFileObject $object): void
    {
        $data = DB::table('form_submissions')->where('id', $object->adopted_submission_id)->value('data');
        if ($data === null) {
            return;
        }
        try {
            $answers = is_string($data) && strlen($data) <= 1048576
                ? json_decode($data, true, 32, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING)
                : null;
        } catch (JsonException) {
            throw new SubmissionFileException(SubmissionFileFailure::ReferenceRequired);
        }
        if (!is_array($answers)) {
            throw new SubmissionFileException(SubmissionFileFailure::ReferenceRequired);
        }
        array_walk_recursive($answers, static function (mixed $value) use ($object): void {
            if ($value === $object->reference) {
                throw new SubmissionFileException(SubmissionFileFailure::ReferenceRequired);
            }
        });
    }

    private function assertDescriptor(SubmissionFileObject $object, FormSubmissionFileDeletion $deletion): void
    {
        if ($deletion->kind !== SubmissionFileDeletionKind::Inventory
            || $deletion->inventory_id !== $object->id || $deletion->inventory_generation !== $object->generation
            || $deletion->disk !== SubmissionFileConfiguration::DISK || $deletion->disk !== $object->disk
            || $deletion->path !== SubmissionFileLocalStore::key($object->id, $object->generation)
            || $deletion->path !== $object->path || $deletion->workspace_id !== $object->workspace_id
            || $deletion->inventory_cleanup_due_at === null) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }
}
