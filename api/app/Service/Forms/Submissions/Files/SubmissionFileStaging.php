<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\SubmissionFileObject;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\PlanPolicy;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;
use WeakMap;

final class SubmissionFileStaging
{
    /** @var WeakMap<PreparedSubmissionFile, SubmissionFileIntent> */
    private WeakMap $issued;
    /** @var WeakMap<CompletionReleaseFence, CompletionReleaseFrame> */
    private WeakMap $completionFrames;
    private readonly object $completionControl;

    public function __construct(
        private readonly NativeEntitlementRoots $roots,
        private readonly SubmissionFileAuthorizer $authorizer,
        private readonly SubmissionFileAccounting $accounting,
        private readonly SubmissionFileSourceReader $sources,
        private readonly SubmissionFileErasure $erasure,
    ) {
        $this->issued = new WeakMap();
        $this->completionFrames = new WeakMap();
        $this->completionControl = new \stdClass();
    }

    public function issueCompletionReleaseFence(SubmissionFileTarget $target): CompletionReleaseFence
    {
        SubmissionFileStripes::assertEntry();
        SubmissionFileConfiguration::admission();
        if ($target->kind !== SubmissionFilePrincipalKind::OwnerUpdate) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $this->rooted($target, fn (NativeEntitlementScope $scope) => $this->authorizer->target($scope, $target));
        $id = strtolower((string) Str::uuid());
        $binding = $target->binding();
        $fence = new CompletionReleaseFence($this, $id, $binding);
        $this->completionFrames[$fence] = new CompletionReleaseFrame($this->completionControl, $target, $id, $binding);

        return $fence;
    }

    public function completionFrameForStripes(CompletionReleaseFence $fence): CompletionReleaseFrame
    {
        $frame = $this->completionFrame($fence);
        $frame->assertArmed();

        return $frame;
    }

    public function heldCompletionRelease(CompletionReleaseFence $fence): CompletionReleaseManifest
    {
        return $this->completionFrame($fence)->heldManifest();
    }

    public function completionReleaseDisposition(CompletionReleaseFence $fence): CompletionReleaseDisposition
    {
        return $this->completionFrame($fence)->disposition();
    }

    public function completionReleaseProof(CompletionReleaseFence $fence): CompletionReleaseProof
    {
        return $this->completionFrame($fence)->releaseProof();
    }

    public function prepare(SubmissionFileIntent $intent, SubmissionFileSource $source): PreparedSubmissionFile
    {
        SubmissionFileStripes::assertEntry();
        $configuration = SubmissionFileConfiguration::admission();
        $target = $intent->target;
        $this->rooted($target, function (NativeEntitlementScope $scope) use ($target, $intent, $source): void {
            [$form, $row] = $this->authorizer->target($scope, $target);
            $this->authorizer->field($form, $row, $intent, $source->kind);
        });
        $store = new SubmissionFileLocalStore($configuration);
        $id = strtolower((string) Str::uuid());
        $generation = strtolower((string) Str::uuid());

        return SubmissionFileStripes::run($store, [$id], function (SubmissionFileStripes $stripes) use ($target, $intent, $source, $store, $id, $generation) {
            $reserved = false;
            try {
                [$form, $field, $maximum] = $this->rooted(
                    $target,
                    fn (NativeEntitlementScope $scope) => $this->accounting->live(
                        $scope,
                        $target->workspaceId,
                        [],
                        $store->binding,
                        $stripes,
                        function (SubmissionFileBudgetSession $budget) use ($scope, $target, $intent, $source, $id, $generation): array {
                            [$form, $row] = $this->authorizer->target($scope, $target);
                            $field = $this->authorizer->field($form, $row, $intent, $source->kind);
                            $configuration = SubmissionFileConfiguration::admission();
                            $maximum = $this->authorizer->maximum($form, $field, $configuration);
                            $budget->reserve($configuration, $intent, $source->kind, $form, $id, $generation, $maximum);

                            return [$form, $field, $maximum];
                        },
                    ),
                );
                $reserved = true;
                $inspection = $stripes->outsideRoots(function () use ($stripes, $id, $generation, $intent, $source, $form, $field, $maximum, $store): array {
                    $inspection = $this->sources->read($stripes, $id, $source, $intent, $form, $field, $maximum);
                    $store->write($stripes, $id, $generation, $inspection['contents']);
                    $actual = $store->inspect($stripes, $id, $generation, $maximum);
                    if ($actual['bytes'] !== $inspection['bytes'] || !hash_equals($actual['digest'], $inspection['digest'])) {
                        throw new SubmissionFileException(SubmissionFileFailure::Tampered);
                    }
                    unset($inspection['contents']);

                    return $inspection;
                });
                $this->rooted($target, fn (NativeEntitlementScope $scope) => $this->accounting->live(
                    $scope,
                    $target->workspaceId,
                    [$id],
                    $store->binding,
                    $stripes,
                    function (SubmissionFileBudgetSession $budget) use ($scope, $target, $intent, $source, $inspection, $id, $generation): void {
                        [$form, $row] = $this->authorizer->target($scope, $target);
                        $field = $this->authorizer->field($form, $row, $intent, $source->kind);
                        if ($inspection['bytes'] > $this->authorizer->maximum($form, $field, SubmissionFileConfiguration::admission())) {
                            throw new SubmissionFileException(SubmissionFileFailure::Capacity);
                        }
                        $budget->assertQuota($form);
                        $budget->ready($budget->object($id, $generation), $inspection);
                    },
                ));
                $prepared = new PreparedSubmissionFile(
                    $id,
                    $generation,
                    $intent->fieldId,
                    $inspection['bytes'],
                    $inspection['mime_type'],
                    $inspection['digest'],
                );
                $this->issued[$prepared] = $intent;

                return $prepared;
            } catch (Throwable $exception) {
                if ($reserved) {
                    try {
                        $this->erasure->abandon($id, $generation, $stripes, $store);
                    } catch (Throwable $cleanupException) {
                        report($cleanupException);
                    }
                }
                throw $exception;
            }
        });
    }

    /**
     * The explicit target is mandatory even for []. The caller owns its bounded
     * post-return publication plan; afterCommit still runs while stripes are held.
     */
    public function withPrepared(
        SubmissionFileTarget $target,
        array $preparedFiles,
        Closure $rootedResponseWrite,
        ?CompletionReleaseFence $fence = null,
    ): mixed {
        SubmissionFileStripes::assertEntry();
        $frame = $fence === null ? null : $this->completionFrame($fence);
        $frame?->consume($this->completionControl, $target);
        try {
            return $this->withPreparedFrame($target, $preparedFiles, $rootedResponseWrite, $fence, $frame);
        } finally {
            $frame?->finish($this->completionControl);
        }
    }

    private function withPreparedFrame(
        SubmissionFileTarget $target,
        array $preparedFiles,
        Closure $rootedResponseWrite,
        ?CompletionReleaseFence $fence,
        ?CompletionReleaseFrame $frame,
    ): mixed {
        $configuration = SubmissionFileConfiguration::admission();
        if (!array_is_list($preparedFiles) || count($preparedFiles) > $configuration->limit('objects_per_write')) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        $handles = [];
        foreach ($preparedFiles as $prepared) {
            if (!$prepared instanceof PreparedSubmissionFile || !isset($this->issued[$prepared])
                || isset($handles[$prepared->id])
                || !hash_equals($this->issued[$prepared]->target->binding(), $target->binding())) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
            }
            $handles[$prepared->id] = $prepared;
        }
        $frame?->cohort($this->completionControl, array_keys($handles));
        $this->rooted($target, fn (NativeEntitlementScope $scope) => $this->authorizer->target($scope, $target));
        $store = new SubmissionFileLocalStore($configuration);

        return SubmissionFileStripes::run($store, array_keys($handles), function (SubmissionFileStripes $stripes) use ($target, $handles, $rootedResponseWrite, $store, $frame) {
            $stripes->outsideRoots(function () use ($handles, $stripes, $store): void {
                foreach ($handles as $prepared) {
                    $object = SubmissionFileObject::findOrFail($prepared->id);
                    $this->assertPrepared($object, $prepared, $store);
                    $actual = $store->inspect($stripes, $object->id, $object->generation, $object->reserved_bytes);
                    if ($actual['bytes'] !== $object->bytes || !hash_equals($actual['digest'], $object->digest)) {
                        throw new SubmissionFileException(SubmissionFileFailure::Tampered);
                    }
                }
            });

            $result = $this->rooted($target, fn (NativeEntitlementScope $scope) => $this->accounting->live(
                $scope,
                $target->workspaceId,
                array_keys($handles),
                $store->binding,
                $stripes,
                function (SubmissionFileBudgetSession $budget) use ($scope, $target, $handles, $rootedResponseWrite, $stripes, $store, $frame) {
                    [$form, $row] = $this->authorizer->target($scope, $target);
                    $configuration = SubmissionFileConfiguration::admission();
                    foreach ($handles as $prepared) {
                        $object = $budget->object($prepared->id, $prepared->generation);
                        $this->assertPrepared($object, $prepared, $store);
                        $field = $this->authorizer->field($form, $row, $this->issued[$prepared], $object->source_kind);
                        if ($object->bytes > $this->authorizer->maximum($form, $field, $configuration)) {
                            throw new SubmissionFileException(SubmissionFileFailure::Capacity);
                        }
                    }
                    $previousUsage = PlanPolicy::signedSubmissionsUsed($form->workspace);
                    $adoption = new SubmissionFileAdoption(
                        $scope,
                        $budget,
                        $stripes,
                        $form,
                        $target,
                        $handles,
                        $row === null ? (int) ($form->submissions()->max('id') ?? 0) : 0,
                        $this->authorizer,
                    );
                    try {
                        if ($frame !== null) {
                            if ($this->roots->current() !== $scope) {
                                throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
                            }
                            $connection = DB::connection();
                            $frame->callbackStarting($this->completionControl, $connection);
                            $control = $this->completionControl;
                            $connection->afterCommit(static fn () => $frame->observeCommit($control));
                        }
                        $result = $rootedResponseWrite($scope, $form, $row, $adoption);
                        $frame?->callbackReturned($this->completionControl);
                        $adoption->finish();
                        $target->publicAuthority?->assertCurrent();
                        PlanPolicy::assertSignedUsageAfterWrite($form->workspace, $previousUsage);

                        return $result;
                    } finally {
                        $adoption->close();
                    }
                },
            ));
            $frame?->rootedWriteReturned($this->completionControl);

            return $result;
        }, $fence);
    }

    private function completionFrame(CompletionReleaseFence $fence): CompletionReleaseFrame
    {
        return $this->completionFrames[$fence]
            ?? throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
    }

    private function rooted(SubmissionFileTarget $target, Closure $work): mixed
    {
        return $this->roots->run($this->authorizer->readSet($target), $this->authorizer->prefix($target), $work);
    }

    private function assertPrepared(SubmissionFileObject $object, PreparedSubmissionFile $prepared, SubmissionFileLocalStore $store): void
    {
        $target = $this->issued[$prepared]->target;
        if ($object->state !== SubmissionFileState::Ready || $object->generation !== $prepared->generation
            || $object->backend_binding !== $store->binding || $object->field_id !== $prepared->fieldId
            || $object->bytes !== $prepared->bytes || $object->mime_type !== $prepared->mimeType
            || $object->digest !== $prepared->digest || $object->disk !== SubmissionFileConfiguration::DISK
            || $object->path !== SubmissionFileLocalStore::key($object->id, $object->generation)
            || $object->workspace_id !== $target->workspaceId || $object->form_id !== $target->formId
            || $object->principal_kind !== $target->kind || $object->actor_id !== $target->actorId
            || $object->form_revision !== $target->formRevision || $object->submission_id !== $target->submissionId
            || $object->submission_revision !== $target->submissionRevision
            || !hash_equals($object->intent_binding, $this->issued[$prepared]->binding())) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        if ($object->expires_at->lte(now())) {
            throw new SubmissionFileException(SubmissionFileFailure::Expired);
        }
    }
}
