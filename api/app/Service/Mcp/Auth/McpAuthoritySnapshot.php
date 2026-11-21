<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;

/** Read-only operation identity recheck after lifecycle locks and before target roots. */
final readonly class McpAuthoritySnapshot
{
    private const COLUMNS = [
        'id', 'user_id', 'principal_id', 'client_id', 'connection_id', 'consent_id', 'consent_version',
        'policy_version', 'operation_type', 'operation_version', 'schema_version', 'execution_authority_version',
        'execution_family_revision', 'execution_targets_hash', 'request_hash', 'proposal_hash', 'binding_hash',
        'authority_fingerprint', 'committed_at', 'result_ciphertext', 'payload_pruned_at', 'expires_at', 'retain_until',
        'subject_operation_id',
    ];

    private const STOP_COLUMNS = ['state', 'cancel_requested_at'];

    private function __construct(
        private ?string $recordId,
        private ?string $scope,
        private ?string $keyHash,
        private ?string $expected,
        private ?string $existingId,
        private ?self $subject = null,
        private ?bool $sourceCommitted = null,
        private bool $stopState = false,
    ) {
    }

    public static function record(McpOperation $operation): self
    {
        $stop = $operation->operation_type === CancellationSchemas::OPERATION;

        return new self($operation->id, null, null, self::stamp($operation, $stop), $operation->id, stopState: $stop);
    }

    public static function admission(string $scope, string $keyHash, ?McpOperation $operation): self
    {
        $stop = $operation?->operation_type === CancellationSchemas::OPERATION;

        return new self(null, $scope, $keyHash, $operation === null ? null : self::stamp($operation, $stop), $operation?->id, stopState: $stop);
    }

    public static function source(McpOperation $operation): self
    {
        return new self(
            $operation->id,
            null,
            null,
            self::stamp($operation, true),
            $operation->id,
            sourceCommitted: $operation->committed_at !== null,
            stopState: true,
        );
    }

    public function withSubject(McpOperation $subject): self
    {
        return $this->withSubjectSnapshot(self::record($subject));
    }

    public function withSubjectSnapshot(self $subject): self
    {
        return new self($this->recordId, $this->scope, $this->keyHash, $this->expected, $this->existingId, $subject, $this->sourceCommitted, $this->stopState);
    }

    public function operationId(): ?string
    {
        return $this->existingId;
    }

    public function identifies(McpOperation $operation): bool
    {
        return $this->existingId !== null
            ? $this->existingId === $operation->id
            : $this->scope !== null && $this->keyHash !== null
                && hash_equals($this->scope, $operation->idempotency_scope)
                && hash_equals($this->keyHash, $operation->idempotency_hash);
    }

    public function assertCurrent(): void
    {
        $query = McpOperation::query();
        $columns = [...self::COLUMNS, ...($this->stopState ? self::STOP_COLUMNS : [])];
        $current = $this->recordId !== null
            ? $query->find($this->recordId, $columns)
            : $query->where('idempotency_scope', $this->scope)->where('idempotency_hash', $this->keyHash)->first($columns);
        if ($this->sourceCommitted !== null && $current !== null && ($current->committed_at !== null) !== $this->sourceCommitted) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        if (($current === null ? null : self::stamp($current, $this->stopState)) !== $this->expected) {
            throw new McpAuthorityChanged('MCP operation discovery changed before target acquisition.');
        }
        $this->subject?->assertCurrent();
    }

    private static function stamp(McpOperation $operation, bool $stop): string
    {
        $value = [];
        foreach ([...self::COLUMNS, ...($stop ? self::STOP_COLUMNS : [])] as $column) {
            $value[$column] = $operation->getRawOriginal($column);
        }

        return hash('sha256', json_encode($value, JSON_THROW_ON_ERROR));
    }
}
