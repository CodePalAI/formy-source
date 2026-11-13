<?php

namespace App\Service\Forms;

use App\Jobs\Form\DeletePendingSubmissionFile;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileErasure;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Turns "this submission is going away" into durable, retryable file deletions.
 *
 * Deleting the row and deleting the object are separate systems and only one of
 * them is transactional, so the intent is written to the database first. If the
 * object store is unreachable the intent survives and a later sweep completes
 * it; without it the file would be orphaned the instant the submission row
 * disappeared, since nothing else records the path.
 *
 * `next_attempt_at` is pushed into the future before dispatching so the row is
 * effectively leased to the job that was just queued, and the periodic
 * retry sweep does not double-dispatch it.
 */
class StageFormSubmissionFileDeletions
{
    /** How long a dispatched deletion holds its lease before a sweep may reclaim it. */
    private const LEASE_MINUTES = 15;

    public function __construct(private SubmissionFilePathService $filePathService)
    {
    }

    public function execute(FormSubmission $submission): void
    {
        app(SubmissionFileErasure::class)->recordForSubmissionDeletion($submission);
        $this->stage($this->descriptors($submission));
    }

    public function stage(array $descriptors): void
    {
        foreach ($descriptors as $descriptor) {
            if ($descriptor['disk'] === SubmissionFileConfiguration::DISK) {
                // Inventory intent above is reclaimed by the existing sweep after stripe release.
                continue;
            }
            $deletion = FormSubmissionFileDeletion::create([
                'kind' => $descriptor['kind'] ?? SubmissionFileDeletionKind::File,
                'path' => $descriptor['path'],
                'disk' => $descriptor['disk'],
                'workspace_id' => $descriptor['workspace_id'],
                'next_attempt_at' => now(),
            ]);

            // Deferring to after-commit keeps a rolled-back delete from queuing
            // a job that would destroy a file whose submission still exists.
            DB::afterCommit(function () use ($deletion) {
                try {
                    $deletion->forceFill([
                        'next_attempt_at' => now()->addMinutes(self::LEASE_MINUTES),
                    ])->save();

                    DeletePendingSubmissionFile::dispatch($deletion->id);
                } catch (Throwable $exception) {
                    report($exception);

                    // Release the lease so the retry sweep picks the row up
                    // promptly rather than after the full lease window.
                    try {
                        $deletion->forceFill(['next_attempt_at' => now()])->save();
                    } catch (Throwable $resetException) {
                        report($resetException);
                    }
                }
            });
        }
    }

    /**
     * Every object this submission owns, de-duplicated by disk and path.
     *
     * Three sources are unioned because none is complete on its own: the
     * registry knows about uploads that a later edit superseded, the live `data`
     * covers submissions written before the registry existed, and `pdf_path`
     * covers the rendered artefact, which lives on a different disk.
     *
     * @return list<array{path: string, disk: string, workspace_id: ?int}>
     */
    private function descriptors(FormSubmission $submission): array
    {
        $form = $submission->form;
        $workspaceId = $form?->workspace_id;
        $uploadsDisk = $this->filePathService->uploadsDisk();

        $registered = FormSubmissionFile::query()
            ->where('form_submission_id', $submission->id)
            ->get(['path', 'disk', 'workspace_id'])
            ->map(fn (FormSubmissionFile $file) => [
                'path' => (string) $file->path,
                'disk' => (string) ($file->disk ?: $uploadsDisk),
                'workspace_id' => $file->workspace_id !== null
                    ? (int) $file->workspace_id
                    : $workspaceId,
            ]);

        $fromData = $form !== null && is_array($submission->data)
            ? collect($this->filePathService->descriptorsFromData($form, $submission->data))
                ->map(fn (array $descriptor) => $descriptor + ['workspace_id' => $workspaceId])
            : collect();

        $pdf = collect($this->filePathService->pdfDescriptors($submission))
            ->map(fn (array $descriptor) => $descriptor + ['workspace_id' => $workspaceId]);

        // Orphaned renditions can outlive a rolled-back writer. Discover their
        // exact server-owned directory only after the response deletion commits.
        $evidence = [
            'kind' => SubmissionFileDeletionKind::EvidencePrefix,
            'path' => sprintf('forms/%d/submissions/%d/evidence', $submission->form_id, $submission->id),
            'disk' => $this->filePathService->pdfDisk(),
            'workspace_id' => null,
        ];

        return $registered
            ->concat($fromData)
            ->concat($pdf)
            ->push($evidence)
            ->unique(fn (array $descriptor) => $descriptor['disk'] . '|' . $descriptor['path'])
            ->values()
            ->all();
    }
}
