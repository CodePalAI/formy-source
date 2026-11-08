<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

final readonly class McpExecutionGrantValidator
{
    public function __construct(
        private McpPrincipalValidator $principals,
        private McpClientRepository $clients,
        private McpOAuthConfig $config,
        private McpExecutionBinding $binding,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private StoredOperation $stored,
    ) {
    }

    /** This validates a persisted execution grant, never an expired OAuth credential. */
    public function forOperation(McpOperation $operation): McpExecutionContext
    {
        [, $grant, $state] = $this->validateRecords($operation, [JobState::Queued->value, JobState::Running->value]);

        return new McpExecutionContext($state, $grant);
    }

    /** Caller holds canonical User, Connection, Client and target roots through the result read phase. */
    public function assertResultAuthority(McpCredentialContext $fresh, McpOperation $operation, ?McpCancellationFrame $frame = null): void
    {
        $frame?->assertCommand($fresh, $operation);
        [$operation, $grant] = $this->resultRecords($fresh, $operation);
        $policy = app(McpOperationPolicies::class)->forOperation($operation->operation_type);
        $adapter = app(OperationAdapters::class)->get($operation->operation_type, $operation->operation_version);
        if (! $policy instanceof McpExecutionPolicy || ! $adapter instanceof DurableOperationAdapter) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $arguments = get_object_vars($this->stored->arguments($operation));
        if ($policy instanceof McpRetainedReadPolicy && $adapter instanceof RetainedResultAdapter) {
            app(McpGrantAuthorizer::class)->authorizeRetained(
                $fresh,
                $operation->operation_type,
                $arguments,
                $this->stored->proposal($operation),
                $this->payloads->open($operation->result_ciphertext, $this->limits->get('result_bytes')),
                $this->requirements($grant),
                $frame,
            );

            return;
        }
        if ($policy instanceof McpEntitlementPolicy || $policy instanceof McpRetainedReadPolicy || $adapter instanceof RetainedResultAdapter) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $authorization = app(McpGrantAuthorizer::class)->authorizeResult($fresh, $operation->operation_type, $arguments, $frame);
        if (! hash_equals($grant->targets_hash, $this->binding->authorizationHash($authorization))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function retainedRequirements(McpCredentialContext $fresh, McpOperation $operation): McpOperationAuthorization
    {
        [, $grant] = $this->resultRecords($fresh, $operation);

        return $this->requirements($grant);
    }

    /** Restores sealed source requirements for control, never a worker or a result-read lease. */
    public function controlRequirements(McpCredentialContext $context, McpOperation $origin): McpOperationAuthorization
    {
        if (DB::transactionLevel() < 1 || ! in_array($origin->operation_type, CancellationSchemas::ORIGINS, true)
            || $origin->subject_operation_id !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $context = app(McpCredentialValidator::class)->revalidate($context);
        $this->stored->assertOwner($context, $origin);
        [$operation, $grant] = $this->records($origin);
        if (! in_array($operation->state, [
            JobState::Queued->value, JobState::Running->value, JobState::Accepted->value,
            JobState::Delivered->value, JobState::Succeeded->value, JobState::PartiallySucceeded->value,
            JobState::Failed->value, JobState::Cancelled->value, JobState::Uncertain->value,
        ], true)) {
            throw new OperationException(OperationFailure::Revoked);
        }
        [$operation, $grant] = $this->verifyRecords($operation, $grant);
        $this->stored->assertOwner($context, $operation);
        if ($context->familyId !== $grant->family_id) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return $this->requirements($grant);
    }

    private function requirements(McpExecutionGrant $grant): McpOperationAuthorization
    {
        return $this->binding->restoreAuthorization(
            $this->payloads->open($grant->payload_ciphertext, $this->limits->get('proposal_bytes')),
        );
    }

    /** @return array{McpOperation, McpExecutionGrant} */
    private function resultRecords(McpCredentialContext $fresh, McpOperation $operation): array
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $fresh = app(McpCredentialValidator::class)->revalidate($fresh);
        $operation = McpOperation::find($operation->id) ?? throw new OperationException(OperationFailure::NotFound);
        $this->stored->assertOwner($fresh, $operation);
        [$operation, $grant] = $this->validateRecords($operation, [
            JobState::Queued->value, JobState::Running->value, JobState::Accepted->value,
            JobState::Delivered->value, JobState::Succeeded->value, JobState::PartiallySucceeded->value,
        ]);
        $this->stored->assertOwner($fresh, $operation);
        if ($fresh->familyId !== $grant->family_id) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return [$operation, $grant];
    }

    /** @return array{McpOperation, McpExecutionGrant, McpPrincipalState} */
    private function validateRecords(McpOperation $operation, array $allowedStates): array
    {
        [$operation, $grant] = $this->records($operation);
        if ($operation->cancel_requested_at !== null || ! in_array($operation->state, $allowedStates, true)) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return $this->verifyRecords($operation, $grant);
    }

    /** @return array{McpOperation, McpExecutionGrant} */
    private function records(McpOperation $operation): array
    {
        $operation = McpOperation::find($operation->id) ?? throw new OperationException(OperationFailure::Revoked);
        $grant = McpExecutionGrant::query()->where('operation_id', $operation->id)->first();
        if ($operation->execution_authority_version !== 1 || $grant === null || $grant->authority_version !== 1) {
            throw new OperationException(OperationFailure::Revoked);
        }
        if ($grant->expires_at->lte(now()) || $operation->expires_at->lte(now()) || $operation->retain_until->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }
        if (! config('mcp.formy.oauth.enabled') || $grant->revoked_at !== null
            || $grant->payload_ciphertext === null || $operation->payload_pruned_at !== null
            || $operation->committed_at === null) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return [$operation, $grant];
    }

    /** @return array{McpOperation, McpExecutionGrant, McpPrincipalState} */
    private function verifyRecords(McpOperation $operation, McpExecutionGrant $grant): array
    {
        foreach ([
            'user_id', 'principal_id', 'client_id', 'connection_id', 'consent_id', 'consent_version',
            'policy_version', 'operation_type', 'operation_version', 'schema_version',
            'request_hash', 'proposal_hash', 'binding_hash', 'authority_fingerprint',
        ] as $key) {
            if ($grant->{$key} !== $operation->{$key}) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        $contract = OperationRegistry::application()->get($operation->operation_type);
        if ($operation->execution_family_revision !== $grant->family_revision
            || $operation->execution_targets_hash !== $grant->targets_hash
            || $grant->expires_at->getTimestamp() !== $operation->expires_at->getTimestamp()
            || $operation->operation_version !== $contract->version) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $reference = $this->stored->reference($operation);
        if ($grant->source_token_id !== $reference->tokenId || $grant->family_id !== $reference->familyId
            || $grant->scope_ceiling !== $reference->tokenScopes
            || ! hash_equals($grant->authority_fingerprint, $reference->authorityFingerprint)
            || ! hash_equals($grant->binding_hash, $this->binding->hash(
                $reference,
                $operation->operation_type,
                $operation->operation_version,
                $operation->schema_version,
                $operation->request_hash,
                $operation->proposal_hash,
                $operation->expires_at,
                $operation->execution_family_revision,
                $operation->execution_targets_hash,
                $operation->subject_operation_id,
                $operation->subject_operation_id === null ? null : $operation->retain_until,
            ))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $this->stored->assertBinding($operation);
        $this->stored->arguments($operation);
        $proposal = $this->stored->proposal($operation);
        if ($proposal->schemaVersion !== $operation->schema_version
            || ! hash_equals($grant->targets_hash, $this->payloads->digest(
                $this->payloads->open($grant->payload_ciphertext, $this->limits->get('proposal_bytes')),
                $this->limits->get('proposal_bytes'),
            ))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $approval = $operation->approval()->first();
        if ($grant->approval_id === null) {
            if ($approval !== null || $contract->classification !== Classification::Direct
                || $proposal->effects !== [] || $operation->state !== JobState::Succeeded->value) {
                throw new OperationException(OperationFailure::InvalidApproval);
            }
        } elseif ($approval === null || $approval->id !== $grant->approval_id
            || $approval->state !== ApprovalState::Approved || $approval->consumed_at === null
            || $approval->bound_at === null || $approval->decided_at === null
            || $approval->bound_user_id !== $grant->user_id || $approval->browser_session_hash === null
            || $approval->consumed_at->gte($approval->expires_at)
            || ! hash_equals($approval->proposal_hash, $grant->proposal_hash)
            || ! hash_equals($approval->binding_hash, $grant->binding_hash)) {
            throw new OperationException(OperationFailure::InvalidApproval);
        }
        foreach ([$grant->consent_expires_at, $grant->family_expires_at, $grant->family_idle_expires_at, $operation->retain_until] as $horizon) {
            if ($grant->expires_at->gt($horizon)) {
                throw new OperationException(OperationFailure::Revoked);
            }
        }
        if ($grant->expires_at->gt(CarbonImmutable::parse($operation->created_at)->addSeconds($this->limits->get('execution_seconds')))) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $family = McpRefreshFamily::query()->find($grant->family_id);
        $source = McpAccessToken::find($grant->source_token_id);
        if ($family === null || $family->principal_id !== $grant->principal_id || $family->revoked_at !== null
            || $family->authority_revision !== $grant->family_revision || $family->expires_at->lte(now())
            || $family->last_used_at->addSeconds($this->config->seconds('refresh_idle_seconds'))->lte(now())
            || ($source !== null && ($source->explicit_revoked_at !== null || $source->user_id !== $grant->principal_id
                || $source->client_id !== $grant->client_id || $source->family_id !== $grant->family_id
                || $source->scopes !== $grant->scope_ceiling))) {
            throw new OperationException(OperationFailure::Revoked);
        }
        try {
            $state = $this->principals->validate($grant->principal_id, $grant->client_id);
        } catch (McpOAuthException $exception) {
            if (! in_array($exception->error, ['invalid_grant', 'invalid_scope'], true)) {
                throw $exception;
            }
            throw new OperationException(OperationFailure::Revoked);
        }
        $client = $this->clients->findActive($grant->client_id);
        $scopes = $grant->scope_ceiling;
        if (! is_array($scopes) || ! array_is_list($scopes)
            || array_filter($scopes, fn ($scope) => ! is_string($scope)) !== []
            || ! in_array('mcp:use', $scopes, true) || $client === null
            || array_diff($scopes, $state->grants->scopes()) || array_diff($scopes, $client->scopes)) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $policy = new McpPolicySnapshot($state, $scopes);
        if ($policy->identifiers() !== $reference->identifiers
            || $grant->issuer !== $policy->identifiers()['issuer'] || $grant->resource_url !== $policy->identifiers()['resource']
            || ! hash_equals($grant->authority_fingerprint, $policy->fingerprint())) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return [$operation, $grant, $state];
    }

    public function revalidate(McpExecutionContext $context, McpOperation $operation): McpExecutionContext
    {
        $fresh = $this->forOperation($operation);
        if ($fresh->grantId !== $context->grantId || $fresh->operationId !== $context->operationId
            || ! hash_equals($fresh->authorityFingerprint(), $context->authorityFingerprint())) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return $fresh;
    }
}
