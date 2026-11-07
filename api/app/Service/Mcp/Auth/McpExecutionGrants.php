<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Audit\AuditLogger;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Cancellation\CancellationAdapter;
use App\Service\Mcp\Cancellation\CancellationPolicy;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;

final readonly class McpExecutionGrants
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpGrantAuthorizer $grants,
        private McpOperationPolicies $policies,
        private McpExecutionAuthorizationLocks $authorizationLocks,
        private McpExecutionGrantValidator $validator,
        private McpExecutionBinding $binding,
        private McpOAuthConfig $config,
        private OperationAdapters $adapters,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private StoredOperation $stored,
        private McpAuthorityPhases $phases,
    ) {
    }

    public function assertAvailable(OperationAdapter $adapter): DurableOperationAdapter
    {
        if (! $adapter instanceof DurableOperationAdapter) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $policy = $this->policies->forOperation($adapter->operationId());
        if (! $policy instanceof McpExecutionPolicy
            || (($policy instanceof McpEntitlementPolicy || $policy instanceof CancellationPolicy)
                && (! $policy instanceof McpRetainedReadPolicy || ! $adapter instanceof RetainedResultAdapter))) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if ($policy instanceof CancellationPolicy && (! $adapter instanceof CancellationAdapter
            || $adapter->canonical() !== $this->adapters->get($adapter->operationId(), $adapter->version()))) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $adapter;
    }

    /** Target roots have already been acquired. Revalidation follows actual authorization-row locks. */
    public function lockAdmission(McpCredentialContext $context, OperationAdapter $adapter, stdClass $arguments, ?McpCancellationFrame $frame = null): McpCredentialContext
    {
        $this->assertAvailable($adapter);
        $this->authorizationLocks->acquire($context, $adapter->operationId(), get_object_vars($arguments), $frame);

        return $this->credentials->revalidate($context);
    }

    /** @return array{expires_at: CarbonImmutable, family_revision: int} */
    public function admission(McpCredentialContext $context, CarbonImmutable $retention, ?SemanticProposal $proposal = null, ?string $operationId = null): array
    {
        $family = McpRefreshFamily::find($context->familyId);
        $consent = McpConsent::find($context->identifiers()['consent_id']);
        if (DB::transactionLevel() < 1 || $family === null || $consent === null || $family->revoked_at !== null
            || $family->principal_id !== $context->identifiers()['principal_id']) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $expires = CarbonImmutable::now()->addSeconds($this->limits->get('execution_seconds'))
            ->min($consent->expires_at)->min($family->expires_at)
            ->min($family->last_used_at->addSeconds($this->config->seconds('refresh_idle_seconds')))
            ->min($retention)->utc()->startOfSecond();
        if ($proposal !== null) {
            $expires = $this->phases->deadline($proposal, $expires, $operationId);
        }
        if ($expires->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }

        return ['expires_at' => $expires, 'family_revision' => $family->authority_revision];
    }

    /** Genuine ledger commit hook; approval consumption, grant and domain/outbox writes share this transaction. */
    public function issueForCommit(McpCredentialContext $context, McpOperation $operation, SemanticProposal $proposal, OperationAdapter $adapter, ?McpCancellationFrame $frame = null): McpExecutionGrant
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $adapter = $this->assertAvailable($adapter);

        return $this->credentials->withLocked($context, function (McpCredentialContext $fresh) use ($operation, $proposal, $adapter, $frame): McpExecutionGrant {
            $arguments = $this->stored->arguments($operation);
            $adapter->lockTargets($fresh, $arguments, $proposal);
            $fresh = $this->lockAdmission($fresh, $adapter, $arguments, $frame);

            return $this->persistForCommit($fresh, $operation, $proposal, $adapter, $frame);
        });
    }

    private function persistForCommit(McpCredentialContext $context, McpOperation $operation, SemanticProposal $proposal, DurableOperationAdapter $adapter, ?McpCancellationFrame $frame = null): McpExecutionGrant
    {
        $current = McpOperation::whereKey($operation->id)->lockForUpdate()->first()
            ?? throw new OperationException(OperationFailure::NotFound);
        if ($current->execution_authority_version !== 1 || $current->committed_at !== null
            || $current->execution_family_revision === null || ! is_string($current->execution_targets_hash)
            || $current->state !== 'awaiting_approval' || $adapter->operationId() !== $current->operation_type
            || $adapter->version() !== $current->operation_version || $current->expires_at->lte(now())
            || $current->executionGrant()->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $context = $this->credentials->revalidate($context);
        $frame?->assertCommand($context, $current);
        $this->stored->assertOwner($context, $current);
        $reference = $this->stored->reference($current);
        if ($reference->tokenId !== $context->tokenId || $reference->familyId !== $context->familyId
            || $reference->tokenScopes !== $context->scopeCeiling()
            || $reference->identifiers !== $context->identifiers()
            || ! hash_equals($reference->authorityFingerprint, $context->authorityFingerprint())
            || ! hash_equals($current->authority_fingerprint, $context->authorityFingerprint())) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $arguments = $this->stored->arguments($current);
        $authorization = $this->grants->authorize($context, $current->operation_type, get_object_vars($arguments), $frame);
        if ($proposal->schemaVersion !== $current->schema_version
            || ! hash_equals($current->proposal_hash, $this->payloads->digest($proposal->value(), $this->limits->get('proposal_bytes')))
            || ! hash_equals($current->execution_targets_hash, $this->binding->authorizationHash($authorization))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $approval = McpApproval::where('operation_id', $current->id)->lockForUpdate()->first();
        if ($approval === null) {
            $this->grants->authorizeDirect($context, $current->operation_type, get_object_vars($arguments));
            if ($proposal->effects !== []) {
                throw new OperationException(OperationFailure::InvalidApproval);
            }
        } elseif ($approval->state !== ApprovalState::Approved || $approval->consumed_at === null
            || $approval->decided_at === null || $approval->bound_at === null
            || $approval->bound_user_id !== $context->actor()->id
            || ! is_string($approval->browser_session_hash) || ! preg_match('/\A[a-f0-9]{64}\z/', $approval->browser_session_hash)
            || $approval->decision_hash !== null || $approval->handoff_ciphertext !== null
            || $approval->decision_expires_at === null || $approval->consumed_at->gte($approval->decision_expires_at)
            || $approval->consumed_at->gte($approval->expires_at) || $approval->consumed_at->gt(now())
            || ! hash_equals($approval->proposal_hash, $current->proposal_hash)
            || ! hash_equals($approval->binding_hash, $current->binding_hash)) {
            throw new OperationException(OperationFailure::InvalidApproval);
        }
        $this->phases->assertProposal($current->operation_type, get_object_vars($arguments), $proposal, $frame, $context);
        $terms = $this->admission($context, $current->retain_until, $proposal, $current->operation_type);
        if ($terms['family_revision'] !== $current->execution_family_revision || $current->expires_at->gt($terms['expires_at'])
            || ! hash_equals($current->binding_hash, $this->binding->hash(
                $reference,
                $current->operation_type,
                $current->operation_version,
                $current->schema_version,
                $current->request_hash,
                $current->proposal_hash,
                $current->expires_at,
                $current->execution_family_revision,
                $current->execution_targets_hash,
                $current->subject_operation_id,
                $current->subject_operation_id === null ? null : $current->retain_until,
            ))) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $family = McpRefreshFamily::findOrFail($context->familyId);
        $consent = McpConsent::findOrFail($current->consent_id);
        $ids = $context->identifiers();
        $grant = new McpExecutionGrant();
        $grant->forceFill([
            'id' => (string) Str::uuid(), 'operation_id' => $current->id, 'approval_id' => $approval?->id,
            'authority_version' => 1,
            ...array_intersect_key($ids, array_flip(['user_id', 'principal_id', 'client_id', 'connection_id', 'consent_id', 'consent_version', 'policy_version'])),
            'issuer' => $ids['issuer'], 'resource_url' => $ids['resource'],
            'family_id' => $context->familyId, 'family_revision' => $current->execution_family_revision,
            'source_token_id' => $context->tokenId, 'scope_ceiling' => $context->scopeCeiling(),
            'operation_type' => $current->operation_type, 'operation_version' => $current->operation_version,
            'schema_version' => $current->schema_version, 'request_hash' => $current->request_hash,
            'proposal_hash' => $current->proposal_hash, 'binding_hash' => $current->binding_hash,
            'authority_fingerprint' => $current->authority_fingerprint, 'targets_hash' => $current->execution_targets_hash,
            'payload_ciphertext' => $this->payloads->seal($this->binding->authorization($authorization), $this->limits->get('proposal_bytes')),
            'consent_expires_at' => $consent->expires_at,
            'family_expires_at' => $family->expires_at,
            'family_idle_expires_at' => $family->last_used_at->addSeconds($this->config->seconds('refresh_idle_seconds')),
            'expires_at' => $current->expires_at,
        ])->save();

        return $grant;
    }

    /** @param Closure(McpExecutionContext, McpOperation, SemanticProposal, DurableOperationAdapter): mixed $callback */
    public function withLocked(McpOperation $snapshot, Closure $callback): mixed
    {
        if ($snapshot->user_id === null || $snapshot->execution_authority_version !== 1) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $operation = McpOperation::find($snapshot->id) ?? throw new OperationException(OperationFailure::Revoked);
        $context = $this->validator->forOperation($operation);
        $adapter = $this->assertAvailable($this->adapters->get($operation->operation_type, $operation->operation_version));
        $arguments = $this->stored->arguments($operation);
        $proposal = $this->stored->proposal($operation);

        return $this->phases->run($context, $operation->operation_type, get_object_vars($arguments), McpAuthorityPhase::Execution, function (McpExecutionContext $context) use ($operation, $adapter, $arguments, $proposal, $callback): mixed {
            $adapter->lockTargets($context, $arguments, $proposal);
            $this->authorizationLocks->acquire($context, $operation->operation_type, get_object_vars($arguments));
            $context = $this->validator->revalidate($context, $operation);
            $this->grants->authorizeExecution($context);
            $operation = McpOperation::whereKey($operation->id)->lockForUpdate()->firstOrFail();
            McpApproval::where('operation_id', $operation->id)->lockForUpdate()->first();
            if (! McpExecutionGrant::whereKey($context->grantId)->lockForUpdate()->first()) {
                throw new OperationException(OperationFailure::Revoked);
            }
            $context = $this->validator->revalidate($context, $operation);
            $this->grants->authorizeExecution($context);

            return AuditLogger::withMcpActor($context->actor(), 'durable', fn () => $callback($context, $operation, $proposal, $adapter));
        }, $proposal);
    }
}
