<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\SubmissionFileObject;
use App\Models\User;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Support\Facades\Gate;

final class SubmissionFileReader
{
    public function __construct(private readonly NativeEntitlementRoots $roots)
    {
    }

    public function describeOwner(
        User $actor,
        Form $form,
        int $submissionId,
        string $fieldId,
        SubmissionFileReference $reference,
    ): SubmissionFileDescriptor {
        return $this->read($actor, $form, $submissionId, $fieldId, $reference, false);
    }

    public function readOwner(
        User $actor,
        Form $form,
        int $submissionId,
        string $fieldId,
        SubmissionFileReference $reference,
    ): SubmissionFileContent {
        return $this->read($actor, $form, $submissionId, $fieldId, $reference, true);
    }

    private function read(
        User $actor,
        Form $target,
        int $submissionId,
        string $fieldId,
        SubmissionFileReference $reference,
        bool $includeContents,
    ): SubmissionFileDescriptor|SubmissionFileContent {
        SubmissionFileStripes::assertEntry();
        if (get_class($actor) !== User::class || !$actor->exists
            || !EntitlementReadSet::identifier($actor->id) || $actor->currentAccessToken() !== null
            || !$target->exists || !EntitlementReadSet::identifier($target->id)
            || !EntitlementReadSet::identifier($submissionId)
            || !preg_match('/\A[a-zA-Z0-9_-]{1,255}\z/', $fieldId)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $actorId = $actor->id;
        $formId = $target->id;
        $workspaceId = $this->discover($actorId, $formId, $submissionId, $fieldId, $reference);
        $readSet = new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspaceId], [$formId => $workspaceId]);
        $store = new SubmissionFileLocalStore(SubmissionFileConfiguration::backend());

        return SubmissionFileStripes::run($store, [$reference->id], function (SubmissionFileStripes $stripes) use (
            $actorId,
            $workspaceId,
            $formId,
            $submissionId,
            $fieldId,
            $reference,
            $readSet,
            $store,
            $includeContents,
        ): SubmissionFileDescriptor|SubmissionFileContent {
            $facts = fn (NativeEntitlementScope $scope): array => $this->facts(
                $scope,
                $readSet,
                $stripes,
                $actorId,
                $workspaceId,
                $formId,
                $submissionId,
                $fieldId,
                $reference,
            );
            $before = $this->roots->run($readSet, [$actorId], $facts);
            SubmissionFileStripes::assertOutside();
            $contents = null;
            try {
                $contents = $stripes->outsideRoots(function () use ($stripes, $store, $reference, $before, $includeContents): ?string {
                    if ($includeContents) {
                        return $store->read($stripes, $reference->id, $reference->generation, $before['object']['bytes'], $before['object']['digest']);
                    }
                    $inspection = $store->inspect($stripes, $reference->id, $reference->generation, $before['object']['bytes']);
                    if ($inspection['bytes'] !== $before['object']['bytes']
                        || !hash_equals($before['object']['digest'], $inspection['digest'])) {
                        throw new SubmissionFileException(SubmissionFileFailure::Tampered);
                    }

                    return null;
                });
                SubmissionFileStripes::assertOutside();
                $metadata = $this->roots->run($readSet, [$actorId], function (NativeEntitlementScope $scope) use ($facts, $before): SubmissionFileDescriptor {
                    $after = $facts($scope);
                    if ($after !== $before) {
                        throw new SubmissionFileException(SubmissionFileFailure::Tampered);
                    }

                    return $this->descriptor($after['object']);
                });
                SubmissionFileStripes::assertOutside();

                return $includeContents ? new SubmissionFileContent($metadata, $contents) : $metadata;
            } finally {
                $contents = null;
            }
        });
    }

    private function discover(int $actorId, int $formId, int $submissionId, string $fieldId, SubmissionFileReference $reference): int
    {
        $actor = User::findOrFail($actorId);
        abort_if($actor->is_blocked, 403);
        $form = Form::whereKey($formId)->firstOrFail();
        abort_unless(EntitlementReadSet::identifier($form->workspace_id) && Gate::forUser($actor)->allows('view', $form), 404);
        $row = $form->submissions()->whereKey($submissionId)->firstOrFail()->setRelation('form', $form);
        abort_unless(Gate::forUser($actor)->allows('view', $row), 404);
        SubmissionFileObject::whereKey($reference->id)->where('generation', $reference->generation)
            ->where('workspace_id', $form->workspace_id)->where('form_id', $formId)->where('field_id', $fieldId)
            ->where('adopted_submission_id', $submissionId)->where('reference', $reference->value())
            ->where('state', SubmissionFileState::Adopted->value)->firstOrFail(['id']);
        $this->assertReference($row, $fieldId, $reference);

        return $form->workspace_id;
    }

    private function facts(
        NativeEntitlementScope $scope,
        EntitlementReadSet $readSet,
        SubmissionFileStripes $stripes,
        int $actorId,
        int $workspaceId,
        int $formId,
        int $submissionId,
        string $fieldId,
        SubmissionFileReference $reference,
    ): array {
        if ($this->roots->active($readSet) !== $scope) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $scope->assertUser($actorId);
        $stripes->assertHeld($reference->id);
        $actor = User::findOrFail($actorId);
        abort_if($actor->is_blocked, 403);
        $form = Form::whereKey($formId)->where('workspace_id', $workspaceId)->firstOrFail();
        $form->setRelation('workspace', $scope->workspace($workspaceId));
        Gate::forUser($actor)->authorize('view', $form);
        $object = SubmissionFileObject::whereKey($reference->id)->lockForUpdate()->firstOrFail();
        $row = $form->submissions()->whereKey($submissionId)->lockForUpdate()->firstOrFail()->setRelation('form', $form);
        Gate::forUser($actor)->authorize('view', $row);
        $this->assertReference($row, $fieldId, $reference);
        $path = SubmissionFileLocalStore::key($reference->id, $reference->generation);
        $bytes = $object->getRawOriginal('bytes');
        $reservedBytes = $object->getRawOriginal('reserved_bytes');
        if ($object->id !== $reference->id || $object->generation !== $reference->generation
            || $object->workspace_id !== $workspaceId || $object->form_id !== $formId
            || $object->field_id !== $fieldId || $object->adopted_submission_id !== $submissionId
            || $object->state !== SubmissionFileState::Adopted || $object->charge !== 'committed'
            || ($object->submission_id !== null && $object->submission_id !== $submissionId)
            || $object->reference !== $reference->value()
            || $object->disk !== SubmissionFileConfiguration::DISK || $object->path !== $path
            || $object->backend_binding !== $stripes->backendBinding()
            || !is_int($bytes) || $bytes < 0 || $bytes > SubmissionFileConfiguration::MAX_OBJECT_BYTES
            || !is_int($reservedBytes) || $reservedBytes < max(1, $bytes)
            || $reservedBytes > SubmissionFileConfiguration::MAX_OBJECT_BYTES
            || !is_string($object->digest) || !preg_match('/\A[a-f0-9]{64}\z/', $object->digest)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $registration = FormSubmissionFile::where('form_submission_id', $submissionId)
            ->where('path_hash', hash('sha256', $path))->lockForUpdate()->firstOrFail();
        if ($registration->path !== $path || $registration->disk !== $object->disk
            || (int) $registration->workspace_id !== $workspaceId) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $attributes = array_intersect_key($object->getRawOriginal(), array_flip([
            ...SubmissionFileObject::IDENTITY, 'adopted_submission_id', 'bytes', 'digest', 'mime_type', 'name', 'charge',
        ]));
        $this->descriptor($attributes);

        return [
            'object' => $attributes,
            'registration' => $registration->only(['id', 'form_submission_id', 'path', 'path_hash', 'disk', 'workspace_id']),
        ];
    }

    private function assertReference(FormSubmission $row, string $fieldId, SubmissionFileReference $reference): void
    {
        $value = $row->data[$fieldId] ?? null;
        abort_unless(in_array($reference->value(), is_array($value) ? $value : [$value], true), 404);
    }

    private function descriptor(array $attributes): SubmissionFileDescriptor
    {
        return new SubmissionFileDescriptor(
            $attributes['reference'],
            $attributes['form_id'],
            $attributes['adopted_submission_id'],
            $attributes['field_id'],
            $attributes['name'],
            $attributes['mime_type'],
            $attributes['bytes'],
        );
    }
}
