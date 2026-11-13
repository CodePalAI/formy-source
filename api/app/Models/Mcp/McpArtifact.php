<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Artifacts\ArtifactFailure;
use App\Service\Mcp\Artifacts\ArtifactState;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Database\Eloquent\Builder;

final class McpArtifact extends McpImmutableRecord
{
    protected $visible = ['id', 'state'];

    protected function casts(): array
    {
        return [
            'workspace_id' => 'integer', 'form_id' => 'integer', 'renderer_version' => 'integer',
            'planned_bytes' => 'integer', 'bytes' => 'integer', 'row_count' => 'integer',
            'state' => ArtifactState::class, 'format' => ExportFormat::class, 'failure_code' => ArtifactFailure::class,
            'expires_at' => 'immutable_datetime', 'published_at' => 'immutable_datetime',
            'invalidated_at' => 'immutable_datetime', 'purged_at' => 'immutable_datetime',
            'next_check_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return [
            'operation_id', 'connection_id', 'workspace_id', 'form_id', 'format', 'renderer_version',
            'binding_hash', 'proposal_hash', 'snapshot_hash', 'content_hash', 'planned_bytes', 'row_count',
            'expires_at', 'created_at',
        ];
    }

    protected function performUpdate(Builder $query)
    {
        foreach (['effect_id', 'bytes', 'published_at', 'invalidated_at', 'purged_at', 'failure_code'] as $column) {
            if ($this->getOriginal($column) !== null && $this->isDirty($column)) {
                throw new OperationException(OperationFailure::InvalidState);
            }
        }
        if ($this->isDirty('state')) {
            $allowed = match ($this->getOriginal('state')) {
                ArtifactState::Pending => [ArtifactState::Available, ArtifactState::Purging],
                ArtifactState::Available => [ArtifactState::Purging],
                ArtifactState::Purging => [ArtifactState::Purged],
                ArtifactState::Purged => [],
            };
            if (! in_array($this->state, $allowed, true)) {
                throw new OperationException(OperationFailure::InvalidState);
            }
        }

        return parent::performUpdate($query);
    }
}
