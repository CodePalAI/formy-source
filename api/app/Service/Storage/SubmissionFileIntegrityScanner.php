<?php

namespace App\Service\Storage;

use App\Models\Forms\Form;
use App\Service\Forms\SubmissionFilePathService;
use Illuminate\Support\Facades\Storage;

/**
 * Walks stored submissions and reports whether the files they reference are
 * actually present in permanent storage.
 *
 * Submissions record a file name at save time; nothing afterwards re-checks
 * that the payload arrived. A storage write that fails silently therefore
 * leaves a submission that looks complete but whose download can only ever
 * return "file not found" — invisible until someone tries to open it.
 *
 * Shared by the recovery command (which acts on the findings) and the
 * scheduled integrity check (which only reports them).
 */
class SubmissionFileIntegrityScanner
{
    /** File is where the submission says it is. */
    public const STATE_OK = 'ok';

    /** Missing from permanent storage but still in temporary storage. */
    public const STATE_RECOVERABLE = 'recoverable';

    /** Missing from permanent storage with no temporary copy left. */
    public const STATE_MISSING = 'missing';

    /** No uuid could be derived, so the temporary key cannot be guessed. */
    public const STATE_UNPARSEABLE = 'unparseable';

    /**
     * Invokes $onFinding for every file reference found, with an array of
     * form_id, submission_id, name, state and (when known) source.
     *
     * @param  callable(array{form_id:int,submission_id:int,name:string,state:string,source:?string}):void  $onFinding
     */
    public function scan(callable $onFinding, ?int $formId = null, int $chunkSize = 500): void
    {
        Form::query()
            ->when($formId, fn ($query, $id) => $query->whereKey($id))
            ->whereNotNull('properties')
            ->chunkById(100, function ($forms) use ($onFinding, $chunkSize) {
                foreach ($forms as $form) {
                    $fileFieldIds = $this->fileFieldIds($form);
                    if (empty($fileFieldIds)) {
                        continue;
                    }

                    $form->submissions()
                        ->select(['id', 'data'])
                        ->chunkById($chunkSize, function ($submissions) use ($form, $fileFieldIds, $onFinding) {
                            foreach ($submissions as $submission) {
                                foreach ($fileFieldIds as $fieldId) {
                                    foreach ((array) data_get($submission->data, $fieldId) as $name) {
                                        if (!is_string($name) || $name === '') {
                                            continue;
                                        }

                                        $onFinding($this->inspect($form, $submission->id, $name, $fieldId));
                                    }
                                }
                            }
                        });
                }
            });
    }

    /**
     * @return array{form_id:int,submission_id:int,name:string,state:string,source:?string}
     */
    public function inspect(Form $form, int $submissionId, string $name, ?string $fieldId = null): array
    {
        $finding = [
            'form_id' => $form->id,
            'submission_id' => $submissionId,
            'name' => $name,
            'state' => self::STATE_OK,
            'source' => null,
        ];

        if (Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $name))) {
            return $finding;
        }

        $uuid = StorageFileNameParser::parse($name)->uuid;
        if (!$uuid) {
            return array_merge($finding, ['state' => self::STATE_UNPARSEABLE]);
        }

        $source = FileUploadPathService::resolveTmpFileUploadPath($uuid, $form, $fieldId);

        return array_merge($finding, [
            'state' => Storage::exists($source) ? self::STATE_RECOVERABLE : self::STATE_MISSING,
            'source' => $source,
        ]);
    }

    /**
     * @return list<string>
     */
    private function fileFieldIds(Form $form): array
    {
        return collect((array) $form->properties)
            // The same predicate the deletion and storage-billing paths use. A
            // `url` field with `file_upload` is stored through `storeFile()`
            // like any other upload, so leaving it out here hid exactly the
            // silent write failure this scanner exists to catch.
            ->filter(fn ($property) => SubmissionFilePathService::carriesUploads($property))
            ->pluck('id')
            ->filter()
            ->values()
            ->all();
    }
}
