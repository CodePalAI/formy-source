<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Database\Eloquent\Builder;

final class McpFormCreationClaim extends McpImmutableRecord
{
    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'workspace_id' => 'integer',
            'form_id' => 'integer',
            'operation_version' => 'integer',
            'consent_version' => 'integer',
            'policy_version' => 'integer',
            'retain_until' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
            'payload_pruned_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return [
            'user_id', 'client_id', 'operation_type', 'operation_version', 'identity_scope', 'key_hash',
            'request_hash', 'workspace_id', 'source_operation_id', 'principal_id', 'connection_id',
            'consent_id', 'consent_version', 'policy_version', 'proposal_hash', 'binding_hash', 'retain_until',
            'created_at',
            ...($this->getOriginal('completed_at') === null ? [] : ['form_id', 'result_hash', 'completed_at']),
            ...($this->getOriginal('payload_pruned_at') === null ? [] : ['payload_pruned_at']),
        ];
    }

    protected function performUpdate(Builder $query)
    {
        $allowed = match ($this->getOriginal('state')) {
            'reserved' => ['reserved', 'created', 'pruned'],
            'created' => ['created', 'pruned'],
            'pruned' => ['pruned'],
            default => [],
        };
        if (! in_array($this->state, $allowed, true)
            || ($this->getOriginal('payload_pruned_at') !== null && $this->payload_ciphertext !== null)
            || ($this->state === 'reserved' && ($this->form_id !== null || $this->completed_at !== null
                || $this->result_hash !== null || $this->payload_ciphertext !== null || $this->payload_pruned_at !== null))
            || ($this->state === 'created' && ($this->completed_at === null || $this->result_hash === null
                || $this->payload_ciphertext === null || $this->payload_pruned_at !== null
                || ($this->getOriginal('state') === 'reserved' && $this->form_id === null)))
            || ($this->state === 'pruned' && ($this->payload_ciphertext !== null || $this->payload_pruned_at === null))) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return parent::performUpdate($query);
    }
}
