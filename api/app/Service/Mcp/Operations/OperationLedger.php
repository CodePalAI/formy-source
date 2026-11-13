<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Audit\AuditLogger;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpAuthorityChanged;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpAuthoritySnapshot;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionAuthorizationLocks;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Lifecycle\FormCreateAdapter;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\JobState;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Passport\Passport;
use stdClass;

final readonly class OperationLedger
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpGrantAuthorizer $grants,
        private OperationAdapters $adapters,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private StoredOperation $stored,
        private McpExecutionGrants $executions,
        private McpExecutionBinding $executionBinding,
        private ApprovalPreviewContracts $previews,
        private McpAuthorityPhases $phases,
        private McpExecutionGrantValidator $executionValidator,
        private McpExecutionAuthorizationLocks $authorizationLocks,
        private McpOperationPolicies $policies,
    ) {
    }

    public function start(McpCredentialContext $context, string $operationId, stdClass $arguments, string $idempotencyKey): stdClass
    {
        return $this->startOperation($context, $operationId, $arguments, $idempotencyKey, 0);
    }

    public function startDurable(McpCredentialContext $context, string $operationId, stdClass $arguments, string $idempotencyKey): stdClass
    {
        return $this->startOperation($context, $operationId, $arguments, $idempotencyKey, 1);
    }

    public function startDurableProjected(McpCredentialContext $context, string $operationId, stdClass $arguments, string $idempotencyKey): ProjectedOperationOutcome
    {
        return $this->startOperation($context, $operationId, $arguments, $idempotencyKey, 1, true);
    }

    private function startOperation(McpCredentialContext $context, string $operationId, stdClass $arguments, string $idempotencyKey, int $authorityVersion, bool $project = false): stdClass|ProjectedOperationOutcome
    {
        if (! preg_match('/\A[A-Za-z0-9._:-]{16,128}\z/', $idempotencyKey)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        $adapter = $this->adapters->get($operationId);
        if ($authorityVersion === 1) {
            $this->executions->assertAvailable($adapter);
        }
        $arguments = $adapter->validate($arguments);
        if ($adapter instanceof FormCreateAdapter
            && ($authorityVersion !== 1 || $arguments->idempotency_key !== $idempotencyKey)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        if ($operationId === CancellationSchemas::OPERATION
            && ($authorityVersion !== 1 || $arguments->idempotency_key !== $idempotencyKey)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        $requestHash = $this->payloads->digest($arguments, $this->limits->get('request_bytes'));
        $context = $this->credentials->revalidate($context);
        $ids = $context->identifiers();
        $scope = $this->payloads->digest((object) [
            'user_id' => $ids['user_id'],
            'client_id' => $ids['client_id'],
            'connection_id' => $ids['connection_id'],
            'consent_id' => $ids['consent_id'],
            'consent_version' => $ids['consent_version'],
            'operation' => $adapter->operationId(),
            'version' => $adapter->version(),
            ...($authorityVersion === 1 ? ['execution_authority_version' => 1] : []),
        ], $this->limits->get('request_bytes'));
        $keyHash = hash('sha256', $idempotencyKey);
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $existing = McpOperation::query()->where('idempotency_scope', $scope)->where('idempotency_hash', $keyHash)->first();
            if ($existing !== null) {
                $this->stored->assertOwner($context, $existing);
                if ($existing->payload_pruned_at !== null) {
                    throw new OperationException(OperationFailure::NotFound);
                }
                if ($existing->execution_authority_version !== $authorityVersion || ! hash_equals($existing->request_hash, $requestHash)) {
                    throw new OperationException(OperationFailure::IdempotencyConflict);
                }
            } elseif ($authorityVersion === 0 && $this->policies->forOperation($operationId) instanceof McpEntitlementPolicy) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $proposal = $existing === null ? null : $this->stored->proposal($existing);
            $committed = $existing?->committed_at === null ? null
                : $this->payloads->open($existing->result_ciphertext, $this->limits->get('result_bytes'));
            $phase = $existing === null ? McpAuthorityPhase::Admission
                : ($project && $committed !== null ? McpAuthorityPhase::Result : McpAuthorityPhase::Status);
            try {
                $run = fn (McpCredentialContext $caller) => $this->phases->run($caller, $operationId, get_object_vars($arguments), $phase, function (McpCredentialContext $fresh, ?McpCancellationFrame $frame = null) use ($adapter, $arguments, $requestHash, $authorityVersion, $scope, $keyHash, $existing, $project): stdClass|ProjectedOperationOutcome {
                    if ($existing !== null) {
                        $current = McpOperation::findOrFail($existing->id);
                        $this->stored->assertBinding($current);
                        $this->authorizeRead($fresh, $current, frame: $frame);
                        if (! $project || $current->committed_at === null) {
                            $this->lockMetadataTargets($fresh, $current, $frame);
                            $current = McpOperation::whereKey($current->id)->lockForUpdate()->firstOrFail();
                        }

                        return $this->admissionOutcome($fresh, $project && $current->committed_at !== null ? $current : $this->expire($current), $project, $frame);
                    }

                    return $this->admit($fresh, $this->phases->adapterForPhase($adapter, $frame), $arguments, $requestHash, $authorityVersion, $scope, $keyHash, $project, $frame);
                }, $proposal, $committed, McpAuthoritySnapshot::admission($scope, $keyHash, $existing));

                return $adapter instanceof FormCreateAdapter
                    ? $adapter->withDiscovery($context, $arguments, $requestHash, $run)
                    : $run($context);
            } catch (McpAuthorityChanged) {
                // Lifecycle serialization changed discovery before any target or domain callback.
            }
        }

        throw new OperationException(OperationFailure::StaleProposal);
    }

    private function admit(
        McpCredentialContext $fresh,
        OperationAdapter $adapter,
        stdClass $arguments,
        string $requestHash,
        int $authorityVersion,
        string $scope,
        string $keyHash,
        bool $project,
        ?McpCancellationFrame $frame = null,
    ): stdClass|ProjectedOperationOutcome {
        $ids = $fresh->identifiers();
        $this->grants->authorize($fresh, $adapter->operationId(), get_object_vars($arguments), $frame);
        $adapter->lockTargets($fresh, $arguments, null);
        if ($authorityVersion === 1) {
            $fresh = $this->executions->lockAdmission($fresh, $adapter, $arguments, $frame);
        }
        $authorization = $this->grants->authorize($fresh, $adapter->operationId(), get_object_vars($arguments), $frame);
        $proposal = $adapter->prepare($fresh, $arguments);
        $this->phases->assertProposal($adapter->operationId(), get_object_vars($arguments), $proposal, $frame, $fresh);
        $contract = OperationRegistry::application()->get($adapter->operationId());
        $approvalRequired = $contract->classification === Classification::ApprovalGated
            || $authorization->requiresApproval || $proposal->effects !== [];
        if ($adapter instanceof FormCreateAdapter && $approvalRequired) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if (! $approvalRequired) {
            $this->grants->authorizeDirect($fresh, $adapter->operationId(), get_object_vars($arguments));
        } else {
            $this->previews->validate($adapter->operationId(), $adapter->version(), $proposal, $adapter->preview($fresh, $proposal));
        }

        $token = Passport::token()->newQuery()->find($fresh->tokenId);
        if ($token === null || $token->expires_at === null) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $retention = CarbonImmutable::now()->addSeconds($this->limits->get('retention_seconds'));
        $retention = $this->phases->retention($adapter->operationId(), $proposal, $retention);
        if ($adapter instanceof FormCreateAdapter) {
            $retention = $adapter->retention($fresh, $proposal, $retention);
        }
        $expires = CarbonImmutable::now()->addSeconds($this->limits->get('lifetime_seconds'))
            ->min(CarbonImmutable::parse($token->expires_at))->min($retention)->utc();
        $familyRevision = null;
        $targetsHash = null;
        if ($authorityVersion === 1) {
            $terms = $this->executions->admission($fresh, $retention);
            $expires = $terms['expires_at'];
            $familyRevision = $terms['family_revision'];
            $targetsHash = $this->executionBinding->authorizationHash($authorization);
        }
        $expires = $this->phases->deadline($proposal, $expires, $adapter->operationId());
        $subjectId = $frame?->target($fresh)->operationId;
        foreach ($proposal->effects as $effect) {
            if ($effect->scheduledAt !== null && $effect->scheduledAt->gte($expires)) {
                throw new OperationException(OperationFailure::Expired);
            }
        }
        $proposalHash = $this->payloads->digest($proposal->value(), $this->limits->get('proposal_bytes'));
        $operation = new McpOperation();
        $operation->forceFill([
            'id' => (string) Str::uuid(),
            ...array_intersect_key($ids, array_flip(['user_id', 'principal_id', 'client_id', 'connection_id', 'consent_id', 'consent_version', 'policy_version'])),
            'operation_type' => $adapter->operationId(),
            'operation_version' => $adapter->version(),
            'schema_version' => $proposal->schemaVersion,
            'execution_authority_version' => $authorityVersion,
            'execution_family_revision' => $familyRevision,
            'execution_targets_hash' => $targetsHash,
            'subject_operation_id' => $subjectId,
            'idempotency_scope' => $scope,
            'idempotency_hash' => $keyHash,
            'request_hash' => $requestHash,
            'proposal_hash' => $proposalHash,
            'authority_fingerprint' => $fresh->authorityFingerprint(),
            'binding_hash' => $authorityVersion === 1 ? $this->executionBinding->hash(
                McpCredentialReference::fromContext($fresh),
                $adapter->operationId(),
                $adapter->version(),
                $proposal->schemaVersion,
                $requestHash,
                $proposalHash,
                $expires,
                $familyRevision,
                $targetsHash,
                $subjectId,
                $subjectId === null ? null : $retention,
            ) : $this->executionBinding->legacyHash(
                McpCredentialReference::fromContext($fresh),
                $adapter->operationId(),
                $adapter->version(),
                $proposal->schemaVersion,
                $proposalHash,
                $expires,
            ),
            'credential_ciphertext' => $this->payloads->seal($this->stored->referenceValue($fresh), $this->limits->get('request_bytes')),
            'request_ciphertext' => $this->payloads->seal($arguments, $this->limits->get('request_bytes')),
            'proposal_ciphertext' => $this->payloads->seal($proposal->value(), $this->limits->get('proposal_bytes')),
            'state' => JobState::AwaitingApproval->value,
            'expires_at' => $expires,
            'retain_until' => $retention,
        ])->save();
        $frame?->assertCommand($fresh, $operation);

        if ($adapter instanceof FormCreateAdapter) {
            return $adapter->withAdmission($fresh, $operation, $proposal, function () use ($fresh, $operation, $proposal, $adapter, $project): stdClass|ProjectedOperationOutcome {
                $this->commit($fresh, $operation, $proposal, $adapter);
                $started = $this->admissionOutcome($fresh, $operation, true);

                return $project ? $started : (object) ['receipt' => $started->receipt, 'approval' => $started->approval];
            });
        }
        if ($approvalRequired) {
            $handoff = bin2hex(random_bytes(32));
            (new McpApproval())->forceFill([
                'id' => (string) Str::uuid(),
                'operation_id' => $operation->id,
                'proposal_hash' => $proposalHash,
                'binding_hash' => $operation->binding_hash,
                'handoff_hash' => hash('sha256', $handoff),
                'handoff_ciphertext' => Crypt::encryptString($handoff),
                'state' => ApprovalState::Pending,
                'expires_at' => CarbonImmutable::now()->addSeconds($this->limits->get('approval_seconds'))
                    ->min($expires)->min(CarbonImmutable::parse($token->expires_at))->utc(),
            ])->save();
        } else {
            $this->commit($fresh, $operation, $proposal, $adapter, $frame);
        }

        return $this->admissionOutcome($fresh, $operation, $project, $frame);
    }

    public function status(McpCredentialContext $context, string $operationId): stdClass
    {
        return $this->read($context, $operationId, McpAuthorityPhase::Status, function (McpCredentialContext $fresh, McpOperation $operation, ?McpCancellationFrame $frame = null): stdClass {
            $this->authorizeRead($fresh, $operation, frame: $frame);

            return OperationReceipt::from($this->expire($operation));
        });
    }

    public function result(McpCredentialContext $context, string $operationId): stdClass
    {
        return $this->read($context, $operationId, McpAuthorityPhase::Result, function (McpCredentialContext $fresh, McpOperation $operation, ?McpCancellationFrame $frame = null): stdClass {
            $projected = $this->projectResult($fresh, $operation, $frame);

            return (object) ['receipt' => OperationReceipt::from($operation->fresh()), 'result' => $projected];
        });
    }

    private function read(McpCredentialContext $context, string $id, McpAuthorityPhase $phase, Closure $callback): stdClass
    {
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $context = $this->credentials->revalidate($context);
            $operation = $this->find($id);
            $this->stored->assertOwner($context, $operation);
            if ($operation->payload_pruned_at !== null) {
                throw new OperationException(OperationFailure::NotFound);
            }
            $this->stored->assertBinding($operation);
            $arguments = $this->stored->arguments($operation);
            $proposal = $this->stored->proposal($operation);
            $committed = $phase !== McpAuthorityPhase::Result || $operation->committed_at === null ? null
                : $this->payloads->open($operation->result_ciphertext, $this->limits->get('result_bytes'));
            $creation = $operation->operation_type === CreateSchemas::OPERATION
                && $operation->schema_version === CreateSchemas::PROPOSAL_VERSION
                && ($proposal->targets[0]->type ?? null) === 'form_initialization';
            $adapter = $creation ? $this->adapters->get($operation->operation_type, $operation->operation_version) : null;
            if ($creation && ! $adapter instanceof FormCreateAdapter) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            try {
                $run = fn (McpCredentialContext $caller) => $this->phases->run($caller, $operation->operation_type, get_object_vars($arguments), $phase, function (McpCredentialContext $fresh, ?McpCancellationFrame $frame = null) use ($operation, $phase, $callback): stdClass {
                    if ($phase === McpAuthorityPhase::Status) {
                        $this->lockMetadataTargets($fresh, $operation, $frame);
                    }
                    $current = $phase === McpAuthorityPhase::Status
                        ? McpOperation::whereKey($operation->id)->lockForUpdate()->firstOrFail()
                        : McpOperation::findOrFail($operation->id);
                    $this->stored->assertBinding($current);

                    return $callback($fresh, $current, $frame);
                }, $proposal, $committed, McpAuthoritySnapshot::record($operation));

                return $adapter instanceof FormCreateAdapter
                    ? $adapter->withDiscovery($context, $arguments, $operation->request_hash, $run)
                    : $run($context);
            } catch (McpAuthorityChanged) {
                // A concurrent admission/commit changed the roots before any domain callback.
            }
        }

        throw new OperationException(OperationFailure::StaleProposal);
    }

    private function admissionOutcome(McpCredentialContext $fresh, McpOperation $operation, bool $project, ?McpCancellationFrame $frame = null): stdClass|ProjectedOperationOutcome
    {
        $current = McpOperation::findOrFail($operation->id);
        $this->stored->assertOwner($fresh, $current);
        $this->stored->assertBinding($current);
        $frame?->assertCommand($fresh, $current);
        if (! $project) {
            $current = McpOperation::whereKey($current->id)->lockForUpdate()->firstOrFail();

            return $this->startReceipt($current);
        }
        $result = null;
        if ($current->committed_at !== null) {
            $arguments = $this->stored->arguments($current);
            $proposal = $this->stored->proposal($current);
            $committed = $this->payloads->open($current->result_ciphertext, $this->limits->get('result_bytes'));
            $result = $frame !== null ? $this->projectResult($fresh, $current, $frame) : $this->phases->run(
                $fresh,
                $current->operation_type,
                get_object_vars($arguments),
                McpAuthorityPhase::Result,
                fn (McpCredentialContext $live) => $this->projectResult($live, $current),
                $proposal,
                $committed,
            );
        } else {
            $current = McpOperation::whereKey($current->id)->lockForUpdate()->firstOrFail();
            if ($current->committed_at !== null) {
                throw new OperationException(OperationFailure::InvalidState);
            }
        }
        $started = $this->startReceipt($current);

        return new ProjectedOperationOutcome($started->receipt, $started->approval, $result);
    }

    private function projectResult(McpCredentialContext $fresh, McpOperation $operation, ?McpCancellationFrame $frame = null): stdClass
    {
        $this->stored->assertOwner($fresh, $operation);
        $this->grants->authorizeStatus($fresh, $operation, $frame);
        if ($operation->retain_until->isPast()) {
            throw new OperationException(OperationFailure::ResultExpired);
        }
        if ($operation->committed_at === null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->grants->authorize($fresh, 'operations.result', ['operation_id' => $operation->id]);
        $adapter = $this->phases->adapterForPhase($this->adapters->get($operation->operation_type, $operation->operation_version), $frame);
        $arguments = $this->stored->arguments($operation);
        $proposal = $this->stored->proposal($operation);
        $result = $this->payloads->open($operation->result_ciphertext, $this->limits->get('result_bytes'));
        $policy = $this->policies->forOperation($operation->operation_type);
        if ($operation->execution_authority_version === 1) {
            if ($policy instanceof McpRetainedReadPolicy && $adapter instanceof RetainedResultAdapter) {
                $requirements = $this->executionValidator->retainedRequirements($fresh, $operation);
                $this->grants->authorizeRetained($fresh, $operation->operation_type, get_object_vars($arguments), $proposal, $result, $requirements, $frame);
                $adapter->lockResultTargets($fresh, $proposal, $result);
                $this->authorizationLocks->retained($fresh, $operation->operation_type, $proposal, $result, $requirements, $frame);
            } elseif ($policy instanceof McpEntitlementPolicy || $policy instanceof McpRetainedReadPolicy || $adapter instanceof RetainedResultAdapter) {
                throw new OperationException(OperationFailure::NotConfigured);
            } else {
                $adapter->lockTargets($fresh, $arguments, $proposal);
                $this->authorizationLocks->acquire($fresh, $operation->operation_type, get_object_vars($arguments));
            }
            $operation = McpOperation::whereKey($operation->id)->lockForUpdate()->firstOrFail();
            McpApproval::where('operation_id', $operation->id)->lockForUpdate()->first();
            McpExecutionGrant::where('operation_id', $operation->id)->lockForUpdate()->first();
            $this->executionValidator->assertResultAuthority($fresh, $operation, $frame);
            if ($adapter instanceof RetainedResultAdapter) {
                $adapter->revalidateResult($fresh, $proposal, $result);
            }
        } elseif ($operation->execution_authority_version === 0 && ! $policy instanceof McpEntitlementPolicy) {
            $reference = $this->stored->reference($operation);
            if ($reference->tokenId !== $fresh->tokenId || $reference->familyId !== $fresh->familyId) {
                throw new OperationException(OperationFailure::Revoked);
            }
            $fresh = $this->credentials->fromReference($reference);
            $adapter->lockTargets($fresh, $arguments, $proposal);
            $this->grants->authorizeResult($fresh, $operation->operation_type, get_object_vars($arguments));
            $operation = McpOperation::whereKey($operation->id)->lockForUpdate()->firstOrFail();
            $this->stored->assertBinding($operation);
        } else {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $projected = $adapter->projectResult($fresh, $proposal, $result);
        $this->payloads->canonical($projected, $this->limits->get('result_bytes'));
        if ($operation->execution_authority_version === 1) {
            $this->executionValidator->assertResultAuthority($fresh, $operation, $frame);
        }

        return $projected;
    }

    private function lockMetadataTargets(McpCredentialContext $context, McpOperation $operation, ?McpCancellationFrame $frame = null): void
    {
        $authorization = $this->grants->authorizeStatus($context, $operation, $frame);
        $workspaces = [];
        $forms = [];
        foreach ($authorization->targets as $target) {
            if ($target->workspaceId !== null) {
                $workspaces[] = $target->workspaceId;
            }
            if ($target->formId !== null) {
                $forms[] = $target->formId;
            }
        }
        DB::table('workspaces')->whereIn('id', array_unique($workspaces))->orderBy('id')->lockForUpdate()->get(['id']);
        DB::table('forms')->whereIn('id', array_unique($forms))->orderBy('id')->lockForUpdate()->get(['id']);
    }

    public function cancel(McpCredentialContext $context, string $operationId, string $idempotencyKey): stdClass
    {
        return $this->startDurable($context, CancellationSchemas::OPERATION, (object) [
            'operation_id' => $operationId, 'idempotency_key' => $idempotencyKey,
        ], $idempotencyKey);
    }

    public function authorizeRead(McpCredentialContext $context, McpOperation $operation, string $action = 'operations.status', ?McpCancellationFrame $frame = null): void
    {
        $this->stored->assertOwner($context, $operation);
        if ($action !== 'operations.status') {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->grants->authorizeStatus($context, $operation, $frame);
    }

    /** Called only within live credential/domain locks, after direct or consumed-approval verification. */
    public function commit(McpCredentialContext $context, McpOperation $operation, SemanticProposal $proposal, OperationAdapter $adapter, ?McpCancellationFrame $frame = null): void
    {
        if (DB::transactionLevel() < 1 || $operation->committed_at !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        if ($operation->execution_authority_version === 0
            && $this->policies->forOperation($operation->operation_type) instanceof McpEntitlementPolicy) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $frame?->assertCommand($context, $operation);
        $this->phases->assertProposal($operation->operation_type, get_object_vars($this->stored->arguments($operation)), $proposal, $frame, $context);
        if ($operation->execution_authority_version === 1) {
            $this->executions->issueForCommit($context, $operation, $proposal, $adapter, $frame);
        } elseif ($operation->execution_authority_version !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $current = McpOperation::query()->whereKey($operation->id)->lockForUpdate()->firstOrFail();
        $this->stored->assertBinding($current);
        if ($current->committed_at !== null || $current->state !== JobState::AwaitingApproval->value
            || $adapter->operationId() !== $current->operation_type || $adapter->version() !== $current->operation_version) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $context = $this->credentials->revalidate($context);
        $this->stored->assertOwner($context, $current);
        $this->grants->authorize($context, $current->operation_type, get_object_vars($this->stored->arguments($current)), $frame);
        if (! hash_equals($current->authority_fingerprint, $context->authorityFingerprint())
            || $current->expires_at->lte(now())) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $approval = $operation->approval()->first();
        if ($approval !== null && ($approval->state !== ApprovalState::Approved || $approval->consumed_at === null
            || ! hash_equals($operation->proposal_hash, $approval->proposal_hash)
            || ! hash_equals($operation->binding_hash, $approval->binding_hash))) {
            throw new OperationException(OperationFailure::InvalidApproval);
        }
        if ($approval === null) {
            $this->grants->authorizeDirect($context, $operation->operation_type, get_object_vars($this->stored->arguments($operation)));
            if ($proposal->effects !== []) {
                throw new OperationException(OperationFailure::InvalidApproval);
            }
        }
        if (! hash_equals($operation->proposal_hash, $this->payloads->digest($proposal->value(), $this->limits->get('proposal_bytes')))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $result = AuditLogger::withMcpActor($context->actor(), 'live', fn () => $adapter->commit($context, $proposal, $operation->id));
        if (! hash_equals($operation->proposal_hash, $this->payloads->digest($proposal->value(), $this->limits->get('proposal_bytes')))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $operation->result_ciphertext = $this->payloads->seal($result, $this->limits->get('result_bytes'));
        $operation->committed_at = now();
        foreach ($proposal->effects as $index => $intent) {
            (new McpOutboxEffect())->forceFill([
                'id' => (string) Str::uuid(),
                'operation_id' => $operation->id,
                'position' => $index + 1,
                'effect_key' => hash('sha256', $operation->id.':'.($index + 1).':'.$operation->proposal_hash),
                'executor' => $intent->executor,
                'payload_hash' => $this->payloads->digest($intent->value(), $this->limits->get('effect_bytes')),
                'destination_hash' => $this->payloads->digest($intent->destination, $this->limits->get('effect_bytes')),
                'payload_ciphertext' => $this->payloads->seal($intent->value(), $this->limits->get('effect_bytes')),
                'state' => EffectState::Pending,
                'available_at' => $intent->scheduledAt ?? now(),
            ])->save();
        }
        OperationTransitions::move($operation, $proposal->effects === [] ? JobState::Succeeded : JobState::Queued);
        if ($proposal->effects !== []) {
            DB::afterCommit(fn () => app(OutboxDispatcher::class)->dispatchOperation($operation->id));
        }
    }

    private function find(string $id): McpOperation
    {
        if (! Str::isUuid($id)) {
            throw new OperationException(OperationFailure::NotFound);
        }

        return McpOperation::query()->find($id) ?? throw new OperationException(OperationFailure::NotFound);
    }

    private function expire(McpOperation $operation): McpOperation
    {
        $approval = $operation->approval()->first();
        if (in_array($operation->state, ['awaiting_approval', 'queued', 'running'], true)
            && ($operation->expires_at->lte(now())
                || ($approval?->state === ApprovalState::Pending && $approval->expires_at->lte(now())))) {
            app(OperationMaintenance::class)->invalidate($operation, OperationFailure::Expired);
            $operation->refresh();
        }

        return $operation;
    }

    private function startReceipt(McpOperation $operation): stdClass
    {
        $approval = $operation->approval()->first();
        $continuation = null;
        if ($approval !== null && $approval->state === ApprovalState::Pending
            && $approval->expires_at->isFuture() && $approval->handoff_ciphertext !== null) {
            $url = config('app.front_url');
            if (! is_string($url) || ! filter_var($url, FILTER_VALIDATE_URL)
                || parse_url($url, PHP_URL_USER) !== null || parse_url($url, PHP_URL_PASS) !== null
                || parse_url($url, PHP_URL_QUERY) !== null || parse_url($url, PHP_URL_FRAGMENT) !== null) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $continuation = (object) [
                'approval_id' => $approval->id,
                'expires_at' => $approval->expires_at->utc()->format('Y-m-d\TH:i:s\Z'),
                'url' => rtrim($url, '/').'/settings/mcp/approvals/'.$approval->id.'#handoff='.Crypt::decryptString($approval->handoff_ciphertext),
            ];
        }

        return (object) ['receipt' => OperationReceipt::from($operation), 'approval' => $continuation];
    }
}
