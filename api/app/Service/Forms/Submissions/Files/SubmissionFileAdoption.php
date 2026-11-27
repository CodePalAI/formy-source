<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Support\Facades\DB;
use LogicException;

/** Request-local DB attachment phase; it has no storage or publication methods. */
final class SubmissionFileAdoption
{
    private bool $open = true;
    private array $adopted = [];
    private ?int $createdId = null;

    public function __construct(
        private readonly NativeEntitlementScope $scope,
        private readonly SubmissionFileBudgetSession $budget,
        private readonly SubmissionFileStripes $stripes,
        private readonly Form $form,
        private readonly SubmissionFileTarget $target,
        private readonly array $handles,
        private readonly int $priorLastId,
        private readonly SubmissionFileAuthorizer $authorizer,
    ) {
    }

    public function attach(
        NativeEntitlementScope $scope,
        FormSubmission $locked,
        SubmissionFileIntent $intent,
        PreparedSubmissionFile $prepared,
    ): AdoptedSubmissionFile {
        $this->assertOpen();
        if ($scope !== $this->scope || ($this->handles[$prepared->id] ?? null) !== $prepared
            || !hash_equals($intent->target->binding(), $this->target->binding())
            || $locked->form_id !== $this->form->id || !$locked->exists || !is_int($locked->id)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        $this->stripes->assertHeld($prepared->id);
        if ($this->target->submissionId !== null) {
            if ($locked->id !== $this->target->submissionId
                || $locked->getRawOriginal('submission_revision') !== $this->target->submissionRevision) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
        } else {
            if ($locked->id <= $this->priorLastId
                || ($this->createdId !== null && $this->createdId !== $locked->id)) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
            $this->createdId = $locked->id;
        }
        $object = $this->budget->object($prepared->id, $prepared->generation);
        if ($object->field_id !== $intent->fieldId || !hash_equals($object->intent_binding, $intent->binding())) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        if ($object->source_kind === SubmissionFileSourceKind::Signature) {
            // File authority is not the separately qualified signing/evidence ceremony.
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        if (isset($this->adopted[$object->id])) {
            return $this->adopted[$object->id];
        }
        $this->budget->adopt($object, $this->form, $locked->id);
        $registration = FormSubmissionFile::firstOrCreate([
            'form_submission_id' => $locked->id, 'path_hash' => hash('sha256', $object->path),
        ], [
            'path' => $object->path, 'disk' => $object->disk, 'workspace_id' => $object->workspace_id,
        ]);
        if (!$registration->exists || $registration->path !== $object->path || $registration->disk !== $object->disk
            || (int) $registration->workspace_id !== $object->workspace_id) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return $this->adopted[$object->id] = new AdoptedSubmissionFile(
            $object->id,
            $object->generation,
            $locked->id,
            $object->field_id,
            $object->reference,
            $object->bytes,
        );
    }

    public function finish(): void
    {
        $this->assertOpen();
        if (count($this->adopted) !== count($this->handles)) {
            throw new SubmissionFileException(SubmissionFileFailure::ReferenceRequired);
        }
        foreach ($this->adopted as $file) {
            $row = FormSubmission::whereKey($file->submissionId)->where('form_id', $this->form->id)->first();
            $value = $row?->data[$file->fieldId] ?? null;
            if ($row === null || !in_array($file->reference, is_array($value) ? $value : [$value], true)) {
                throw new SubmissionFileException(SubmissionFileFailure::ReferenceRequired);
            }
            $object = $this->budget->object($file->id, $file->generation);
            if ($object->expires_at->lte(now())) {
                throw new SubmissionFileException(SubmissionFileFailure::Expired);
            }
            $this->authorizer->committedField($this->form, $row, $this->target->field($file->fieldId), $object->source_kind);
        }
    }

    public function close(): void
    {
        $this->open = false;
    }

    public function __serialize(): array
    {
        throw new LogicException('Native file adoption cannot leave its transaction.');
    }

    private function assertOpen(): void
    {
        if (!$this->open || DB::transactionLevel() !== $this->scope->transactionLevel()) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        $this->scope->assertOpen();
    }
}
