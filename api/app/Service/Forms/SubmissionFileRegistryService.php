<?php

namespace App\Service\Forms;

use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;

/**
 * Records the storage objects a submission owns, as they are written.
 *
 * Without this registry the only evidence of a submission's files is its own
 * `data`, which is destroyed by the delete that needs it and silently loses
 * track of uploads that a later edit replaced.
 */
class SubmissionFileRegistryService
{
    public function __construct(private SubmissionFilePathService $filePathService)
    {
    }

    /**
     * Register the uploads referenced by a snapshot of a submission's answers.
     *
     * `insertOrIgnore` against the `(form_submission_id, path_hash)` unique
     * index makes this idempotent, which matters because the same snapshot is
     * tracked on every save.
     */
    public function track(FormSubmission $submission, array $data): void
    {
        $form = $submission->form;

        if ($form === null || $submission->id === null) {
            return;
        }

        $this->insert(
            $submission,
            $this->filePathService->descriptorsFromData($form, $data)
        );
    }

    /**
     * Register the stamp layers recorded on a submission's own signatures.
     */
    public function trackStamps(FormSubmission $submission): void
    {
        if ($submission->id === null) {
            return;
        }

        $this->insert($submission, $this->filePathService->stampDescriptors($submission));
    }

    /**
     * Register stamp layers a signer in a signing round left on a submission.
     *
     * @param  list<string>  $names
     */
    public function trackStampFiles(FormSubmission $submission, array $names): void
    {
        if ($submission->id === null || $names === []) {
            return;
        }

        $this->insert($submission, $this->filePathService->stampFileDescriptors((int) $submission->form_id, $names));
    }

    /**
     * Register the rendered PDF artefact for a submission.
     */
    public function trackPdf(FormSubmission $submission): void
    {
        if ($submission->id === null) {
            return;
        }

        $this->insert($submission, $this->filePathService->pdfDescriptors($submission));
    }

    /**
     * @param list<array{path: string, disk: string}> $descriptors
     */
    private function insert(FormSubmission $submission, array $descriptors): void
    {
        if ($descriptors === []) {
            return;
        }

        $now = now();
        $workspaceId = $submission->form?->workspace_id;

        $rows = collect($descriptors)
            ->map(fn (array $descriptor) => [
                'form_submission_id' => $submission->id,
                'path' => $descriptor['path'],
                'path_hash' => hash('sha256', $descriptor['path']),
                'workspace_id' => $workspaceId,
                'disk' => $descriptor['disk'],
                'created_at' => $now,
                'updated_at' => $now,
            ])
            ->all();

        FormSubmissionFile::query()->insertOrIgnore($rows);
    }
}
