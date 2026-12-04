<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Rules\StorageFile;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\FormRevision;
use App\Service\Forms\LogicHiddenAnswers;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Services\AnnualReport\AnnualReportResponseLock;
use Illuminate\Support\Facades\Gate;

final class SubmissionFileAuthorizer
{
    public function __construct(private readonly NativeEntitlementRoots $roots)
    {
    }

    public function readSet(SubmissionFileTarget $target): EntitlementReadSet
    {
        return new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$target->workspaceId],
            [$target->formId => $target->workspaceId],
        );
    }

    public function prefix(SubmissionFileTarget $target): array
    {
        return match ($target->kind) {
            SubmissionFilePrincipalKind::OwnerCreate, SubmissionFilePrincipalKind::OwnerUpdate => [
                $target->actorId ?? throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent),
            ],
            SubmissionFilePrincipalKind::PublicAnswer => [],
        };
    }

    /** @return array{Form, ?FormSubmission} Complete roots are held before any response lock. */
    public function target(NativeEntitlementScope $scope, SubmissionFileTarget $target): array
    {
        if ($this->roots->active($this->readSet($target)) !== $scope) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $workspace = $scope->workspace($target->workspaceId);
        $form = Form::whereKey($target->formId)->where('workspace_id', $workspace->id)
            ->withCount(['submissions' => fn ($query) => $query->where('status', FormSubmission::STATUS_COMPLETED)])
            ->firstOrFail();
        $form->setRelation('workspace', $workspace);
        $row = $target->submissionId === null ? null : $form->submissions()->whereKey($target->submissionId)
            ->lockForUpdate()->firstOrFail()->setRelation('form', $form);
        if ($target->kind === SubmissionFilePrincipalKind::PublicAnswer) {
            ($target->publicAuthority ?? throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent))
                ->authorize($form, $row);
        } else {
            $scope->assertUser($target->actorId);
            $actor = User::findOrFail($target->actorId);
            abort_if($actor->is_blocked, 403);
            Gate::forUser($actor)->authorize('update', $row ?? $form);
            if ($row !== null) {
                AnnualReportResponseLock::assertEditable($row);
            }
            abort_if($row?->isLockedForOwnerEdits(), 423);
        }
        FormRevision::check($form, $target->formRevision);
        if ($row !== null) {
            SubmissionRevision::check($row, $target->submissionRevision);
        }

        return [$form, $row];
    }

    public function field(Form $form, ?FormSubmission $row, SubmissionFileIntent $intent, SubmissionFileSourceKind $kind): array
    {
        return $this->allowedField($form, $intent, $kind, array_replace($row?->data ?? [], $intent->target->answers()));
    }

    public function committedField(Form $form, FormSubmission $row, SubmissionFileIntent $intent, SubmissionFileSourceKind $kind): array
    {
        return $this->allowedField($form, $intent, $kind, $row->data);
    }

    private function allowedField(Form $form, SubmissionFileIntent $intent, SubmissionFileSourceKind $kind, array $answers): array
    {
        $field = collect($form->properties ?? [])->first(fn (array $field) => ($field['id'] ?? null) === $intent->fieldId);
        if (!is_array($field) || ($field['pdf_display_mode'] ?? null) === 'pdf_only') {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        if ($kind === SubmissionFileSourceKind::Signature) {
            if (($field['type'] ?? null) !== 'signature' || $intent->target->kind !== SubmissionFilePrincipalKind::PublicAnswer) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
        } elseif (!in_array($field['type'] ?? null, ['files', 'url'], true)
            || (($field['type'] ?? null) === 'url' && !($field['file_upload'] ?? false))
            || !$form->hasFeature('file_upload')) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        foreach ($form->properties as $property) {
            if (($property['type'] ?? null) === 'computed') {
                unset($answers[$property['id']]);
            }
        }
        // A respondent's field shows or hides on the totals their screen
        // shows, which leave out the answers their path dropped.
        $answers = array_replace($answers, $intent->target->kind === SubmissionFilePrincipalKind::PublicAnswer
            ? LogicHiddenAnswers::computedValues($form, $answers)
            : app(ComputedFieldResolver::class)->resolveForForm($form, $answers));
        if (($intent->target->kind === SubmissionFilePrincipalKind::PublicAnswer
                && FormLogicPropertyResolver::isHidden($field, $answers, $form))
            || FormLogicPropertyResolver::isDisabled($field, $answers, $form)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return $field;
    }

    public function maximum(Form $form, array $field, SubmissionFileConfiguration $configuration): int
    {
        return min(StorageFile::maxSizeForField($form, $field), $configuration->limit('object_bytes'));
    }
}
