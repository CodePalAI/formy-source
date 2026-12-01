<?php

namespace App\Service\Mcp\Control;

use App\Models\Forms\Form;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpExportSource;
use App\Models\Mcp\McpOperation;
use App\Models\UserWorkspace;
use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Artifacts\ArtifactRecords;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthoritySnapshot;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpEntitlementLifecycleLocks;
use App\Service\Mcp\Auth\McpExecutionAuthorizationLocks;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Cancellation\CancellationPlan;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\ExportScope;
use App\Service\Mcp\Exports\ExportSources;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationCancellation;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\OperationReceipt;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Plans\NativeEntitlementRoots;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class McpCancellationAuthority
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpCancellationOrigins $origins,
        private StoredOperation $stored,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private McpExecutionBinding $binding,
        private McpExecutionGrantValidator $executions,
        private McpExecutionAuthorizationLocks $authorizationLocks,
        private McpGrantAuthorizer $grants,
        private NativeEntitlementRoots $roots,
    ) {
    }

    public function discover(
        McpCredentialContext $caller,
        string $targetOperationId,
        McpAuthorityPhase $phase,
        ?SemanticProposal $controlProposal = null,
        ?stdClass $controlResult = null,
    ): McpCancellationTarget {
        if (DB::transactionLevel() !== 0 || in_array($phase, [McpAuthorityPhase::Direct, McpAuthorityPhase::Execution], true)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        (new SchemaValidator())->validate(Scalars::uuid(), $targetOperationId);
        $caller = $this->credentials->revalidate($caller);
        $origin = McpOperation::find($targetOperationId) ?? throw new OperationException(OperationFailure::NotFound);
        $this->stored->assertOwner($caller, $origin);
        if (! in_array($origin->operation_type, CancellationSchemas::ORIGINS, true) || $origin->subject_operation_id !== null) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $this->availableContent($origin);
        $this->stored->assertBinding($origin);
        $reference = $this->stored->reference($origin);
        if ($caller->familyId !== $reference->familyId) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $source = $this->stored->proposal($origin);
        $arguments = $this->stored->arguments($origin);
        $this->preflight($caller, $origin, $source, $phase);
        $mode = $origin->committed_at === null ? CancellationProofMode::Pending : CancellationProofMode::Committed;
        $plan = $controlProposal === null ? null : CancellationPlan::fromProposal($controlProposal);
        if ($plan !== null && ($plan->source()->operation_id !== $origin->id
            || ($phase !== McpAuthorityPhase::Status && $plan->source()->proof_mode !== $mode->value))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        if ($controlProposal === null && ($phase !== McpAuthorityPhase::Admission || $origin->cancel_requested_at !== null
            || ! in_array($origin->state, ['awaiting_approval', 'queued', 'running'], true))) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        if ($phase !== McpAuthorityPhase::Status && $mode === CancellationProofMode::Pending) {
            $this->pendingContext($origin);
        }
        $root = $this->origins->discover($origin, $arguments, $source, $mode, $phase);
        [$expires, $retention] = $phase === McpAuthorityPhase::Status && $plan !== null
            ? [CarbonImmutable::parse($plan->source()->expires_at), CarbonImmutable::parse($plan->source()->retain_until)]
            : $this->horizons($origin, $source, $mode);
        $target = new McpCancellationTarget(
            $origin->id,
            $origin->operation_type,
            $origin->operation_version,
            $origin->schema_version,
            $phase === McpAuthorityPhase::Status && $plan !== null ? CancellationProofMode::from($plan->source()->proof_mode) : $mode,
            $origin->binding_hash,
            $origin->proposal_hash,
            $origin->execution_targets_hash,
            $root,
            $expires,
            $retention,
            $phase === McpAuthorityPhase::Status ? McpAuthoritySnapshot::record($origin) : McpAuthoritySnapshot::source($origin),
        );
        $plan?->assertTarget($target);
        if ($controlResult !== null) {
            if ($plan === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $plan->result($controlResult);
        }

        return $target;
    }

    /** Common roots precede the ledger pair; this reads only exact frozen row identities. */
    public function lockDomainFacts(McpCredentialContext $caller, McpCancellationTarget $target, McpAuthorityPhase $phase): void
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->origins->assertInstalled($target);
        if ($target->root instanceof CompletedExportCancellationRoot) {
            $root = $target->root;
            if (DB::table('workspaces')->where('id', $root->workspaceId)->lockForUpdate()->first(['id']) === null) {
                throw new OperationException(OperationFailure::NotFound);
            }
            $form = Form::query()->where('workspace_id', $root->workspaceId)->whereKey($root->formId)
                ->lockForUpdate()->first(['id', 'workspace_id', 'definition_revision']);
            if ($form === null) {
                throw new OperationException(OperationFailure::NotFound);
            }
            if ($phase !== McpAuthorityPhase::Status) {
                app(ScopedSubmissionReader::class)->lockSnapshotRows($form, $root->rowIds);
            }
        }
        $this->authorizationLocks->common($caller);
    }

    public function assertWitness(
        McpCredentialContext $caller,
        McpCancellationTarget $target,
        McpAuthorityPhase $phase,
        ?SemanticProposal $controlProposal = null,
    ): void {
        $this->origins->assertInstalled($target);
        if ($target->root instanceof NativeCancellationRoot) {
            $scope = $this->roots->active($target->root->readSet);
            if ($scope->lifecycleBinding() !== McpEntitlementLifecycleLocks::identity($caller)) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $scope->assertUser($caller->actor()->id);
            if ($phase !== McpAuthorityPhase::Status) {
                $origin = McpOperation::find($target->operationId) ?? throw new OperationException(OperationFailure::NotFound);
                $source = $this->stored->proposal($origin);
                if ($source->entitlementWitness === null
                    || ($controlProposal !== null && $controlProposal->entitlementWitness === null)) {
                    throw new OperationException(OperationFailure::StaleProposal);
                }
                $scope->assertWitness($source->entitlementWitness);
                if ($controlProposal !== null) {
                    $scope->assertWitness($controlProposal->entitlementWitness);
                }
            }
        } elseif ($controlProposal?->entitlementWitness !== null) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function authorize(
        McpCredentialContext $caller,
        McpCancellationTarget $target,
        McpAuthorityPhase $phase,
        ?SemanticProposal $controlProposal = null,
        ?stdClass $controlResult = null,
    ): McpOperationAuthorization {
        $caller = $this->credentials->revalidate($caller);
        $this->assertWitness($caller, $target, $phase, $controlProposal);
        if ($phase === McpAuthorityPhase::Status) {
            $origin = $this->source($caller, $target, $phase);
            $metadata = $this->grants->authorizeStatus($caller, $origin);

            return $this->union($origin->operation_type, $metadata, $metadata);
        }
        [$origin, $source, $arguments, $original] = $this->proof($caller, $target, $controlProposal);
        $this->grants->authorizeControlRequirements($caller, $origin->operation_type, $original);
        if ($target->root instanceof NativeCancellationRoot && $target->mode === CancellationProofMode::Committed) {
            $result = $this->payloads->open($origin->result_ciphertext, $this->limits->get('result_bytes'));
            $target->root->adapter->lockResultTargets($caller, $source, $result);
            $this->authorizationLocks->retained($caller, $origin->operation_type, $source, $result, $original);
            $current = $this->grants->authorizeRetained($caller, $origin->operation_type, get_object_vars($arguments), $source, $result, $original);
            $target->root->adapter->revalidateResult($caller, $source, $result);
        } else {
            $target->root->adapter->lockTargets($caller, $arguments, $source);
            $this->authorizationLocks->acquire($caller, $origin->operation_type, get_object_vars($arguments));
            $current = $this->grants->authorize($caller, $origin->operation_type, get_object_vars($arguments));
            if (! hash_equals($target->requirementsHash, $this->binding->authorizationHash($current))) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            if ($target->root instanceof CompletedExportCancellationRoot) {
                $plan = ExportPlan::fromProposal($source);
                if (! McpExportSource::whereKey($origin->id)->exists()) {
                    throw new OperationException(OperationFailure::ResultExpired);
                }
                app(ExportSources::class)->forOperation($origin, $plan);
                app(ExportScope::class)->restore($caller, $plan);
                if ($target->mode === CancellationProofMode::Committed) {
                    $result = (new SchemaValidator())->validate(ExportSchemas::committed(), $this->payloads->open(
                        $origin->result_ciphertext,
                        $this->limits->get('result_bytes'),
                    ), ErrorCode::InvalidOutput);
                    if ($result->operation_id !== $origin->id) {
                        throw new OperationException(OperationFailure::StaleProposal);
                    }
                    app(ArtifactRecords::class)->bound($origin, $plan, $result->artifact_id);
                }
            } else {
                foreach ($source->targets as $expected) {
                    if (Form::withTrashed()->whereKey($expected->id)->value('definition_revision') !== $expected->revision) {
                        throw new OperationException(OperationFailure::StaleProposal);
                    }
                }
            }
        }
        $this->grants->authorizeControlRequirements($caller, $origin->operation_type, $original);
        $this->assertWitness($caller, $target, $phase, $controlProposal);
        if ($controlResult !== null) {
            if ($controlProposal === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            CancellationPlan::fromProposal($controlProposal)->result($controlResult);
        }

        return $this->union($origin->operation_type, $original, $current);
    }

    public function capture(McpCredentialContext $caller, McpCancellationFrame $frame, stdClass $arguments): SemanticProposal
    {
        $target = $frame->target($caller);
        if ($frame->phase !== McpAuthorityPhase::Admission || $arguments->operation_id !== $target->operationId) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->authorize($caller, $target, $frame->phase);
        [$origin, $source, , $requirements] = $this->proof($caller, $target, null);
        $effects = $this->effects($origin, $source, $target->mode);
        $maximum = $effects->whereIn('state', [EffectState::Pending, EffectState::Leased, EffectState::Sending])->count();
        $witness = $target->root instanceof NativeCancellationRoot ? $this->roots->active($target->root->readSet)->witness() : null;

        return CancellationPlan::capture($arguments, $target, $origin, $source, $requirements, $maximum, $witness)->proposal();
    }

    public function stop(McpCredentialContext $caller, McpCancellationFrame $frame, SemanticProposal $proposal): stdClass
    {
        $target = $frame->target($caller);
        $plan = CancellationPlan::fromProposal($proposal);
        $plan->assertTarget($target);
        $this->authorize($caller, $target, $frame->phase, $proposal);
        [$origin, $source] = $this->proof($caller, $target, $proposal);
        $effects = $this->effects($origin, $source, $target->mode);
        $pending = $origin->approval()->first()?->state === ApprovalState::Pending;
        $newlyCancelled = $effects->whereIn('state', [EffectState::Pending, EffectState::Leased])->count();
        $outcome = $origin->cancel_requested_at !== null ? 'already_requested'
            : (in_array($origin->state, ['awaiting_approval', 'queued', 'running'], true) ? 'cancellation_requested' : 'no_unstarted_work');
        if ($outcome === 'cancellation_requested') {
            app(OperationCancellation::class)->locked($origin, OperationFailure::Cancelled);
        } else {
            $newlyCancelled = 0;
        }
        $result = $plan->result((object) [
            'target_operation_id' => $origin->id,
            'outcome' => $outcome,
            'pending_approval_cancelled' => $outcome === 'cancellation_requested' && $pending
                && $origin->approval()->first()?->state === ApprovalState::Cancelled,
            'newly_cancelled_items' => $newlyCancelled,
            'target_receipt_at_commit' => OperationReceipt::from($origin->fresh()),
            'rollback' => 'not_performed',
        ]);
        $this->authorize($caller, $target, $frame->phase, $proposal, $result);

        return $result;
    }

    private function source(McpCredentialContext $caller, McpCancellationTarget $target, McpAuthorityPhase $phase): McpOperation
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->origins->assertInstalled($target);
        $origin = McpOperation::find($target->operationId) ?? throw new OperationException(OperationFailure::NotFound);
        $this->stored->assertOwner($caller, $origin);
        $this->availableContent($origin);
        $this->stored->assertBinding($origin);
        if ($origin->subject_operation_id !== null || $origin->operation_type !== $target->operationType
            || $origin->operation_version !== $target->operationVersion || $origin->schema_version !== $target->schemaVersion
            || $origin->binding_hash !== $target->bindingHash || $origin->proposal_hash !== $target->proposalHash
            || $origin->execution_targets_hash !== $target->requirementsHash
            || $origin->execution_authority_version !== 1
            || $this->stored->reference($origin)->familyId !== $caller->familyId
            || ($phase !== McpAuthorityPhase::Status && ($origin->committed_at === null) !== ($target->mode === CancellationProofMode::Pending))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $origin;
    }

    /** @return array{McpOperation, SemanticProposal, stdClass, McpOperationAuthorization} */
    private function proof(McpCredentialContext $caller, McpCancellationTarget $target, ?SemanticProposal $control): array
    {
        $origin = $this->source($caller, $target, McpAuthorityPhase::Approval);
        $source = $this->stored->proposal($origin);
        $arguments = $this->stored->arguments($origin);
        $plan = $control === null ? null : CancellationPlan::fromProposal($control);
        $plan?->assertTarget($target);
        if ($plan !== null) {
            $original = $this->binding->restoreAuthorization($plan->source()->requirements);
            $this->grants->authorizeControlRequirements($caller, $origin->operation_type, $original);
            if (JsonValue::canonical($control->targets) !== JsonValue::canonical($source->targets)
                || JsonValue::canonical($control->fields) !== JsonValue::canonical($source->fields)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        if ($target->mode === CancellationProofMode::Pending) {
            $originalContext = $this->pendingContext($origin);
            $original = $this->grants->authorize($originalContext, $origin->operation_type, get_object_vars($arguments));
            if (OperationRegistry::application()->get($origin->operation_type)->classification === Classification::Direct
                && ! $original->requiresApproval && $source->effects === []) {
                throw new OperationException(OperationFailure::InvalidState);
            }
        } else {
            $original = $this->executions->controlRequirements($caller, $origin);
        }
        if (! hash_equals($target->requirementsHash, $this->binding->authorizationHash($original))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        [$expires, $retention] = $this->horizons($origin, $source, $target->mode);
        if (! $expires->equalTo($target->expiresAt) || ! $retention->equalTo($target->retainUntil)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return [$origin, $source, $arguments, $original];
    }

    private function pendingContext(McpOperation $origin): McpCredentialContext
    {
        $approval = $origin->approval()->first();
        if ($origin->committed_at !== null || $origin->result_ciphertext !== null || $origin->executionGrant()->exists()
            || $origin->effects()->exists() || $approval === null
            || ! hash_equals($origin->binding_hash, $approval->binding_hash)
            || ! hash_equals($origin->proposal_hash, $approval->proposal_hash)
            || ! in_array($approval->state, [ApprovalState::Pending, ApprovalState::Cancelled, ApprovalState::Denied], true)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        try {
            return $this->credentials->fromReference($this->stored->reference($origin));
        } catch (McpOAuthException $failure) {
            if (! in_array($failure->error, ['invalid_token', 'invalid_grant'], true)) {
                throw $failure;
            }
            throw new OperationException(OperationFailure::Revoked);
        }
    }

    /** @return array{CarbonImmutable, CarbonImmutable} */
    private function horizons(McpOperation $origin, SemanticProposal $source, CancellationProofMode $mode): array
    {
        $retention = $origin->retain_until;
        $expires = $origin->expires_at->min($retention);
        $nativeDeadline = $source->entitlementWitness?->deadline();
        if ($nativeDeadline !== null) {
            $expires = $expires->min($nativeDeadline);
            $retention = $retention->min($nativeDeadline);
        }
        if ($origin->operation_type === 'submissions.export') {
            $deadline = ExportPlan::fromProposal($source)->deadline();
            $expires = $expires->min($deadline);
            $retention = $retention->min($deadline);
        }
        if ($mode === CancellationProofMode::Pending) {
            $approval = $origin->approval()->first();
            $token = McpAccessToken::find($this->stored->reference($origin)->tokenId);
            if ($approval === null || $token === null || $origin->executionGrant()->exists()) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $expires = $expires->min($approval->expires_at)->min($token->expires_at);
        } else {
            $grant = McpExecutionGrant::where('operation_id', $origin->id)->first();
            if ($grant === null || $grant->authority_version !== 1 || $grant->revoked_at !== null || $grant->payload_ciphertext === null) {
                throw new OperationException(OperationFailure::Revoked);
            }
            foreach ([$grant->expires_at, $grant->consent_expires_at, $grant->family_expires_at, $grant->family_idle_expires_at] as $bound) {
                $expires = $expires->min($bound);
            }
        }
        $expires = $expires->utc()->startOfSecond();
        $retention = $retention->utc()->startOfSecond();
        if ($expires->lte(now()) || $retention->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }

        return [$expires, $retention];
    }

    private function effects(McpOperation $origin, SemanticProposal $proposal, CancellationProofMode $mode): \Illuminate\Database\Eloquent\Collection
    {
        $effects = $origin->effects()->lockForUpdate()->get();
        $keys = $mode === CancellationProofMode::Pending ? [] : CancellationPlan::effectKeys($origin->id, $origin->proposal_hash, count($proposal->effects));
        if ($effects->pluck('effect_key')->all() !== $keys) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $effects;
    }

    private function availableContent(McpOperation $origin): void
    {
        if ($origin->payload_pruned_at !== null || $origin->retain_until->lte(now())) {
            throw new OperationException(OperationFailure::ResultExpired);
        }
    }

    private function preflight(McpCredentialContext $caller, McpOperation $origin, SemanticProposal $proposal, McpAuthorityPhase $phase): void
    {
        $contract = OperationRegistry::application()->get($origin->operation_type);
        $required = [...$contract->authorization->grants, ...$contract->authorization->disclosureGrants, Grant::JobsRead, Grant::JobsCancel];
        if ($origin->operation_type === 'submissions.export' && $phase !== McpAuthorityPhase::Status) {
            $required[] = Grant::SensitiveDataRead;
        }
        $fields = array_column($proposal->fields, 'field_ids', 'form_id');
        foreach ($proposal->targets as $target) {
            if ($target->type !== 'form' || ! UserWorkspace::query()->where('user_id', $caller->actor()->id)
                ->where('workspace_id', $target->workspace_id)->whereIn('role', ['admin', 'user'])->exists()) {
                throw new OperationException(OperationFailure::NotFound);
            }
            foreach ($required as $grant) {
                if (! in_array($grant->value, $caller->scopeCeiling(), true)
                    || ! $caller->grants()->allowsWorkspace(
                        $grant,
                        $target->workspace_id,
                        $target->id,
                        $phase === McpAuthorityPhase::Status ? [] : ($fields[$target->id] ?? [])
                    )) {
                    throw new OperationException(OperationFailure::NotFound);
                }
            }
        }
    }

    private function union(string $originId, McpOperationAuthorization $original, McpOperationAuthorization $current): McpOperationAuthorization
    {
        $targets = [];
        foreach ([...$original->targets, ...$current->targets] as $target) {
            if ($target->workspaceId === null || $target->formId === null || $target->collectionKind !== null || $target->collectionIds !== []) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $key = $target->workspaceId.':'.$target->formId;
            $fields = array_values(array_unique([...($targets[$key]?->fieldIds ?? []), ...$target->fieldIds]));
            sort($fields, SORT_STRING);
            $targets[$key] = McpAuthorizationTarget::fromRecorded((object) [
                'workspace_id' => $target->workspaceId, 'form_id' => $target->formId, 'field_ids' => $fields,
                'collection_kind' => null, 'collection_ids' => [],
            ]);
        }
        ksort($targets, SORT_STRING);
        $contract = OperationRegistry::application()->get($originId);
        $sensitive = $original->usesSensitiveData || $current->usesSensitiveData;
        $required = [];
        foreach ([
            ...$contract->authorization->grants, ...$contract->authorization->disclosureGrants,
            ...($sensitive ? $contract->authorization->conditionalGrants : []),
            ...$original->additionalGrants, ...$current->additionalGrants, Grant::JobsRead, Grant::JobsCancel,
        ] as $grant) {
            $required[$grant->value] = $grant;
        }
        ksort($required, SORT_STRING);

        return new McpOperationAuthorization(array_values($targets), $sensitive, true, array_values($required));
    }
}
