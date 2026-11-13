<?php

namespace App\Jobs\Form;

use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\SubmissionFileDeletionKind;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileErasure;
use App\Service\Storage\WorkspaceStorageService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * Removes one staged storage object and credits its bytes back to the
 * workspace quota.
 *
 * The quota is only adjusted after the object is confirmed gone, so a failing
 * deletion never hands a workspace free space it hasn't actually reclaimed. The
 * staging row is likewise deleted last: while it exists the deletion is still
 * owed, which is what makes the whole path retryable.
 */
class DeletePendingSubmissionFile implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 5;

    public int $timeout = 120;

    public int $uniqueFor = 7200;

    public const EVIDENCE_BATCH_SIZE = 250;

    public function __construct(public int $deletionId)
    {
    }

    public function handle(): void
    {
        $deletion = FormSubmissionFileDeletion::find($this->deletionId);

        if (!$deletion) {
            return;
        }

        try {
            if ($deletion->inventory_id !== null || $deletion->kind === SubmissionFileDeletionKind::Inventory
                || $deletion->disk === SubmissionFileConfiguration::DISK) {
                app(SubmissionFileErasure::class)->execute($deletion->id);

                return;
            }
            // Resolving the disk inside the guard so a bad or removed disk name
            // is recorded on the row like any other failure, rather than
            // exploding before the row can learn why it keeps failing.
            $disk = Storage::disk($deletion->disk ?: config('filesystems.default'));

            if ($deletion->kind === SubmissionFileDeletionKind::EvidencePrefix) {
                if (!$this->deleteEvidenceBatch($deletion, $disk)) {
                    $deletion->forceFill(['next_attempt_at' => now()->addMinute()])->save();
                    return;
                }
                $deletion->delete();
                return;
            }

            if ($disk->exists($deletion->path)) {
                // Measure before deleting; afterwards the size is unknowable.
                $size = $this->sizeOf($disk, $deletion->path);

                if (!$disk->delete($deletion->path)) {
                    throw new RuntimeException("Unable to delete submission file at {$deletion->path}.");
                }

                WorkspaceStorageService::remove($deletion->workspace_id, $size);
            }

            $deletion->delete();
        } catch (Throwable $exception) {
            $deletion->forceFill([
                'attempts' => $deletion->attempts + 1,
                'last_error' => $exception->getMessage(),
            ])->save();

            throw $exception;
        }
    }

    private function deleteEvidenceBatch(FormSubmissionFileDeletion $deletion, FilesystemAdapter $disk): bool
    {
        if ($deletion->workspace_id !== null
            || !preg_match('~\Aforms/([1-9][0-9]*)/submissions/([1-9][0-9]*)/evidence\z~D', $deletion->path, $ids)) {
            throw new RuntimeException('Invalid server-owned submission evidence deletion.');
        }
        if (FormSubmission::whereKey($ids[2])->exists()) {
            throw new RuntimeException('Submission evidence cannot be erased while its response exists.');
        }

        $count = 0;
        foreach ($disk->getDriver()->listContents($deletion->path, false) as $entry) {
            if (!$entry->isFile() || dirname($entry->path()) !== $deletion->path) {
                throw new RuntimeException('Unexpected object in the submission evidence directory.');
            }
            if (!$disk->delete($entry->path())) {
                throw new RuntimeException('Cannot erase a submission evidence object.');
            }
            if (++$count >= self::EVIDENCE_BATCH_SIZE) {
                return false;
            }
        }

        return true;
    }

    private function sizeOf($disk, string $path): int
    {
        try {
            return (int) $disk->size($path);
        } catch (Throwable $exception) {
            // A driver that cannot report size must not block the deletion;
            // the quota simply stays as-is rather than being credited.
            report($exception);

            return 0;
        }
    }

    public function middleware(): array
    {
        return [
            (new WithoutOverlapping("submission-file-deletion:{$this->deletionId}"))
                ->releaseAfter(60)
                ->expireAfter(300),
        ];
    }

    public function uniqueId(): string
    {
        return (string) $this->deletionId;
    }

    public function backoff(): array
    {
        return [60, 300, 900, 3600];
    }
}
