<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\Mcp\McpFormCreationClaim;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\Lifecycle\CreateResult;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use stdClass;

final readonly class FormCreationClaims
{
    private const HINT_COLUMNS = [
        'id', 'user_id', 'client_id', 'identity_scope', 'key_hash', 'request_hash', 'workspace_id', 'form_id',
        'source_operation_id', 'state', 'retain_until', 'completed_at', 'payload_pruned_at',
    ];

    public function __construct(private OperationPayloads $payloads, private OperationLimits $limits)
    {
    }

    public function available(): bool
    {
        if (! Schema::hasTable('mcp_form_creation_claims') || ! Schema::hasColumns('mcp_form_creation_claims', [
            ...self::HINT_COLUMNS, 'operation_type', 'operation_version', 'principal_id', 'connection_id',
            'consent_id', 'consent_version', 'policy_version', 'proposal_hash', 'binding_hash',
            'result_hash', 'payload_ciphertext',
        ])) {
            return false;
        }
        foreach (Schema::getIndexes('mcp_form_creation_claims') as $index) {
            if ($index['unique'] && $index['columns'] === ['identity_scope', 'key_hash']) {
                return true;
            }
        }

        return false;
    }

    public function identity(McpCredentialContext $context, stdClass $input): array
    {
        $input = CreateSchemas::validateInput($input);
        $ids = $context->identifiers();

        return [
            $this->payloads->digest((object) [
                'user_id' => $ids['user_id'], 'client_id' => $ids['client_id'],
                'operation' => CreateSchemas::OPERATION, 'version' => 1,
            ], $this->limits->get('request_bytes')),
            hash('sha256', $input->idempotency_key),
        ];
    }

    /** No payload columns, decryption or authorization at discovery time. */
    public function discover(string $identity, string $key): ?stdClass
    {
        $claim = McpFormCreationClaim::query()->where('identity_scope', $identity)->where('key_hash', $key)
            ->first(self::HINT_COLUMNS);

        return $claim === null ? null : self::hint($claim);
    }

    public static function hint(McpFormCreationClaim $claim): stdClass
    {
        $value = [];
        foreach (self::HINT_COLUMNS as $column) {
            $attribute = $claim->{$column};
            $value[$column] = $attribute instanceof CarbonImmutable
                ? $attribute->utc()->format('Y-m-d\TH:i:s.u\Z') : $attribute;
        }

        return (object) $value;
    }

    public function lock(McpCredentialContext $context, FormCreationDiscoveryFrame $frame): ?McpFormCreationClaim
    {
        $this->scope($context, $frame);
        $claim = McpFormCreationClaim::query()->where('identity_scope', $frame->identityScope)
            ->where('key_hash', $frame->keyHash)->lockForUpdate()->first();
        $frame->assertDiscovery($claim);
        if ($claim !== null) {
            $this->assertIdentity($context, $frame, $claim);
        }

        return $claim;
    }

    /** Reservation precedes the initializer's domain savepoint. */
    public function admit(McpCredentialContext $context, McpOperation $operation, SemanticProposal $proposal, FormCreationDiscoveryFrame $frame): void
    {
        $this->scope($context, $frame);
        $plan = FormCreatePlan::fromProposal($proposal);
        $plan->assertInput($frame->input());
        $ids = $context->identifiers();
        if (! $operation->exists || $operation->operation_type !== CreateSchemas::OPERATION
            || $operation->operation_version !== 1 || $operation->schema_version !== CreateSchemas::PROPOSAL_VERSION
            || $operation->execution_authority_version !== 1 || $operation->committed_at !== null
            || $operation->request_hash !== $frame->requestHash || $operation->idempotency_hash !== $frame->keyHash
            || $proposal->changes->claim_id !== $frame->claimId) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        foreach (['user_id', 'client_id', 'principal_id', 'connection_id', 'consent_id', 'consent_version', 'policy_version'] as $column) {
            if ($operation->{$column} !== $ids[$column]) {
                throw new OperationException(OperationFailure::InvalidState);
            }
        }
        $claim = $this->lock($context, $frame);
        if ($plan->recovering()) {
            if ($claim === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $this->facts($context, $frame, $claim);
        } else {
            if ($claim !== null) {
                throw new OperationException(OperationFailure::IdempotencyConflict);
            }
            $claim = new McpFormCreationClaim();
            $claim->forceFill([
                'id' => $frame->claimId,
                ...array_intersect_key($ids, array_flip([
                    'user_id', 'client_id', 'principal_id', 'connection_id', 'consent_id', 'consent_version', 'policy_version',
                ])),
                'operation_type' => CreateSchemas::OPERATION,
                'operation_version' => 1,
                'identity_scope' => $frame->identityScope,
                'key_hash' => $frame->keyHash,
                'request_hash' => $frame->requestHash,
                'workspace_id' => $plan->workspaceId(),
                'source_operation_id' => $operation->id,
                'proposal_hash' => $operation->proposal_hash,
                'binding_hash' => $operation->binding_hash,
                'state' => 'reserved',
                'retain_until' => $operation->retain_until,
            ]);
            if (! $claim->save() || ! $claim->exists) {
                throw new OperationException(OperationFailure::InternalFailure);
            }
        }
        $frame->admit($claim);
    }

    public function complete(McpCredentialContext $context, FormCreationDiscoveryFrame $frame, SemanticProposal $proposal, string $operationId, stdClass $result): void
    {
        $frame->assertAdmitted();
        $this->scope($context, $frame);
        $plan = FormCreatePlan::fromProposal($proposal);
        $result = (new CreateResult())->validate($result, $proposal);
        (new FormLifecycleAccess())->nativeScope($context, $frame->readSet($result), $proposal);
        $claim = McpFormCreationClaim::query()->whereKey($frame->claimId)->lockForUpdate()->firstOrFail();
        $this->assertIdentity($context, $frame, $claim);
        if ($plan->recovering() || $claim->source_operation_id !== $operationId || $claim->state !== 'reserved'
            || $claim->completed_at !== null || $claim->payload_pruned_at !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $claim->form_id = $result->form_id;
        $claim->result_hash = $this->payloads->digest($result, $this->limits->get('result_bytes'));
        $claim->payload_ciphertext = $this->payloads->seal((object) [
            'version' => 1,
            'claim_id' => $claim->id,
            'source_operation_id' => $operationId,
            'request_hash' => $claim->request_hash,
            'proposal_hash' => $claim->proposal_hash,
            'binding_hash' => $claim->binding_hash,
            'definition' => $proposal->changes->definition,
            'required_grants' => $proposal->changes->required_grants,
            'result' => $result,
        ], $this->limits->get('proposal_bytes'));
        $claim->state = 'created';
        $claim->completed_at = now();
        if (! $claim->save()) {
            throw new OperationException(OperationFailure::InternalFailure);
        }
    }

    /** Called only after current action/disclosure/native authorization under the fixed roots. */
    public function facts(McpCredentialContext $context, FormCreationDiscoveryFrame $frame, McpFormCreationClaim $claim): stdClass
    {
        $this->scope($context, $frame);
        $this->assertIdentity($context, $frame, $claim);
        if ($claim->retain_until->lte(now()) || $claim->payload_pruned_at !== null) {
            throw new OperationException(OperationFailure::ResultExpired);
        }
        if ($claim->state !== 'created' || $claim->completed_at === null || $claim->form_id === null
            || $claim->payload_ciphertext === null) {
            throw new OperationException(OperationFailure::IdempotencyConflict);
        }
        $native = new FormLifecycleAccess();
        $access = new FormCreateAccess($native);
        $workspace = $access->authorize($context, $frame);
        $native->nativeScope($context, new EntitlementReadSet(
            EntitlementProfile::FormDefinition,
            [$claim->workspace_id],
            [$claim->form_id => $claim->workspace_id],
        ));
        $access->form($context, $workspace, $claim->form_id);
        $source = $this->source($claim);
        if ($source->payload_pruned_at !== null || $source->retain_until->lte(now())) {
            throw new OperationException(OperationFailure::ResultExpired);
        }
        if ($source->state !== 'succeeded' || $source->committed_at === null) {
            throw new OperationException(OperationFailure::IdempotencyConflict);
        }
        $facts = $this->payloads->open($claim->payload_ciphertext, $this->limits->get('proposal_bytes'));
        $keys = array_keys(get_object_vars($facts));
        sort($keys);
        if ($keys !== ['binding_hash', 'claim_id', 'definition', 'proposal_hash', 'request_hash', 'required_grants', 'result', 'source_operation_id', 'version']
            || $facts->version !== 1 || $facts->claim_id !== $claim->id || $facts->source_operation_id !== $source->id
            || $facts->request_hash !== $claim->request_hash || $facts->proposal_hash !== $claim->proposal_hash
            || $facts->binding_hash !== $claim->binding_hash || ! $facts->definition instanceof stdClass
            || $facts->required_grants !== array_column(FormCreatePlan::GRANTS, 'value')
            || ! $facts->result instanceof stdClass) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        $result = (new CreateResult())->validateData($facts->result);
        if ($result->form_id !== $claim->form_id || $result->workspace_id !== $claim->workspace_id
            || $result->outcome !== 'created'
            || ! hash_equals($claim->result_hash, $this->payloads->digest($result, $this->limits->get('result_bytes')))) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return $facts;
    }

    public function retention(McpFormCreationClaim $claim): CarbonImmutable
    {
        return $claim->retain_until->min($this->source($claim)->retain_until);
    }

    public function current(McpCredentialContext $context, FormCreationDiscoveryFrame $frame): McpFormCreationClaim
    {
        $this->scope($context, $frame);
        $claim = McpFormCreationClaim::query()->whereKey($frame->claimId)->first()
            ?? throw new OperationException(OperationFailure::NotFound);
        $this->assertIdentity($context, $frame, $claim);

        return $claim;
    }

    /** Privacy erases the entire stable creation family, never its spent-key barrier. */
    public function pruneForOperation(McpOperation $operation): ?string
    {
        if ($operation->operation_type !== CreateSchemas::OPERATION
            || $operation->schema_version !== CreateSchemas::PROPOSAL_VERSION || ! Schema::hasTable('mcp_form_creation_claims')) {
            return null;
        }
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $claim = McpFormCreationClaim::query()->where('user_id', $operation->user_id)
            ->where('client_id', $operation->client_id)->where('key_hash', $operation->idempotency_hash)
            ->where('request_hash', $operation->request_hash)->lockForUpdate()->first();
        if ($claim === null || $claim->payload_pruned_at !== null) {
            return null;
        }
        $claim->payload_ciphertext = null;
        $claim->payload_pruned_at = now();
        $claim->state = 'pruned';
        if (! $claim->save()) {
            throw new OperationException(OperationFailure::InternalFailure);
        }

        return $claim->id;
    }

    public function pendingPrivacyOperations(int $limit, ?string $claimId = null): array
    {
        if ($limit < 1 || $limit > 500 || DB::transactionLevel() !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        if (! Schema::hasTable('mcp_form_creation_claims')) {
            return [];
        }

        return McpOperation::query()->where('operation_type', CreateSchemas::OPERATION)
            ->where('operation_version', 1)->where('schema_version', CreateSchemas::PROPOSAL_VERSION)
            ->whereNull('payload_pruned_at')->whereExists(function ($query) use ($claimId): void {
                $query->selectRaw('1')->from('mcp_form_creation_claims as creation')
                    ->when($claimId !== null, fn ($query) => $query->where('creation.id', $claimId))
                    ->whereColumn('creation.user_id', 'mcp_operations.user_id')
                    ->whereColumn('creation.client_id', 'mcp_operations.client_id')
                    ->whereColumn('creation.key_hash', 'mcp_operations.idempotency_hash')
                    ->whereColumn('creation.request_hash', 'mcp_operations.request_hash')
                    ->where(fn ($query) => $query->whereNotNull('creation.payload_pruned_at')
                        ->orWhere('creation.retain_until', '<=', now()));
            })->orderBy('id')->limit($limit)->get()->all();
    }

    private function scope(McpCredentialContext $context, FormCreationDiscoveryFrame $frame): void
    {
        $frame->assertCredential($context);
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        (new FormLifecycleAccess())->nativeScope($context, $frame->readSet());
    }

    private function assertIdentity(McpCredentialContext $context, FormCreationDiscoveryFrame $frame, McpFormCreationClaim $claim): void
    {
        $ids = $context->identifiers();
        if ($claim->id !== $frame->claimId || $claim->user_id !== $ids['user_id'] || $claim->client_id !== $ids['client_id']
            || $claim->identity_scope !== $frame->identityScope || $claim->key_hash !== $frame->keyHash
            || $claim->operation_type !== CreateSchemas::OPERATION || $claim->operation_version !== 1) {
            throw new OperationException(OperationFailure::NotFound);
        }
        if (! hash_equals($claim->request_hash, $frame->requestHash) || $claim->workspace_id !== $frame->input()->workspace_id) {
            throw new OperationException(OperationFailure::IdempotencyConflict);
        }
    }

    private function source(McpFormCreationClaim $claim): McpOperation
    {
        $source = McpOperation::query()->whereKey($claim->source_operation_id)->first([
            'id', 'user_id', 'client_id', 'principal_id', 'connection_id', 'consent_id', 'consent_version', 'policy_version',
            'operation_type', 'operation_version', 'schema_version', 'execution_authority_version',
            'request_hash', 'proposal_hash', 'binding_hash', 'state', 'committed_at', 'retain_until', 'payload_pruned_at',
        ]) ?? throw new OperationException(OperationFailure::NotFound);
        foreach (['user_id', 'client_id', 'principal_id', 'connection_id', 'consent_id', 'consent_version',
            'policy_version', 'operation_type', 'operation_version', 'request_hash', 'proposal_hash', 'binding_hash'] as $key) {
            if ($source->{$key} !== $claim->{$key}) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
        }
        if ($source->schema_version !== CreateSchemas::PROPOSAL_VERSION || $source->execution_authority_version !== 1) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return $source;
    }
}
