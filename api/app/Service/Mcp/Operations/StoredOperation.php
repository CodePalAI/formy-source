<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use stdClass;

final readonly class StoredOperation
{
    public function __construct(
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private McpExecutionBinding $bindings,
    ) {
    }

    public function reference(McpOperation $operation): McpCredentialReference
    {
        $value = $this->payloads->open($operation->credential_ciphertext, $this->limits->get('request_bytes'));
        $identifiers = [];
        foreach ($value->identifiers as $entry) {
            $identifiers[$entry->key] = $entry->value;
        }

        return new McpCredentialReference(
            $identifiers,
            $value->token_id,
            $value->family_id,
            $value->token_scopes,
            $value->authority_fingerprint,
        );
    }

    public function referenceValue(McpCredentialContext $context): stdClass
    {
        $reference = McpCredentialReference::fromContext($context);

        return (object) [
            'identifiers' => array_map(
                fn (string $key, mixed $value) => (object) ['key' => $key, 'value' => $value],
                array_keys($reference->identifiers),
                array_values($reference->identifiers),
            ),
            'token_id' => $reference->tokenId,
            'family_id' => $reference->familyId,
            'token_scopes' => $reference->tokenScopes,
            'authority_fingerprint' => $reference->authorityFingerprint,
        ];
    }

    public function arguments(McpOperation $operation): stdClass
    {
        $value = $this->payloads->open($operation->request_ciphertext, $this->limits->get('request_bytes'));
        if (! hash_equals($operation->request_hash, $this->payloads->digest($value, $this->limits->get('request_bytes')))) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return $value;
    }

    public function proposal(McpOperation $operation): SemanticProposal
    {
        $value = $this->payloads->open($operation->proposal_ciphertext, $this->limits->get('proposal_bytes'));
        if (! hash_equals($operation->proposal_hash, $this->payloads->digest($value, $this->limits->get('proposal_bytes')))) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return SemanticProposal::fromValue($value);
    }

    public function assertOwner(McpPolicyContext $context, McpOperation $operation): void
    {
        $ids = $context->identifiers();
        foreach (['user_id', 'principal_id', 'client_id', 'connection_id', 'consent_id', 'consent_version', 'policy_version'] as $key) {
            if ($operation->{$key} !== $ids[$key]) {
                throw new OperationException(OperationFailure::NotFound);
            }
        }
    }

    public function assertBinding(McpOperation $operation): void
    {
        if ($operation->operation_type === CancellationSchemas::OPERATION) {
            if ($operation->execution_authority_version !== 1 || $operation->subject_operation_id === null
                || $operation->subject_operation_id === $operation->id) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $subject = McpOperation::query()->find($operation->subject_operation_id, [
                'id', 'operation_type', 'payload_pruned_at', 'retain_until',
            ]);
            if ($subject === null || $subject->payload_pruned_at !== null || $subject->retain_until->lte(now())) {
                throw new OperationException(OperationFailure::ResultExpired);
            }
            if (! in_array($subject->operation_type, CancellationSchemas::ORIGINS, true)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        } elseif ($operation->subject_operation_id !== null) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $reference = $this->reference($operation);
        if ($operation->execution_authority_version === 0) {
            if ($operation->execution_family_revision !== null || $operation->execution_targets_hash !== null
                || $operation->executionGrant()->exists()) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $expected = $this->bindings->legacyHash(
                $reference,
                $operation->operation_type,
                $operation->operation_version,
                $operation->schema_version,
                $operation->proposal_hash,
                $operation->expires_at,
            );
        } elseif ($operation->execution_authority_version === 1 && is_int($operation->execution_family_revision)
            && $operation->execution_family_revision >= 0 && is_string($operation->execution_targets_hash)
            && preg_match('/\A[a-f0-9]{64}\z/', $operation->execution_targets_hash)) {
            $expected = $this->bindings->hash(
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
            );
        } else {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        if (! hash_equals($expected, $operation->binding_hash)
            || ! hash_equals($reference->authorityFingerprint, $operation->authority_fingerprint)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }
}
