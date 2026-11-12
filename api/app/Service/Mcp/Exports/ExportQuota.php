<?php

namespace App\Service\Mcp\Exports;

use App\Models\Mcp\McpArtifact;
use App\Service\Mcp\Artifacts\ArtifactState;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Support\Facades\DB;

final readonly class ExportQuota
{
    public function __construct(private ExportLimits $limits)
    {
    }

    /** Caller holds the canonical connection mutex; expired blobs still consume space until purged. */
    public function assertCapacity(McpPolicyContext $context, ?string $existingOperationId = null): void
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $connection = $context->identifiers()['connection_id'];
        $pending = DB::table('mcp_export_sources')->join('mcp_operations', 'mcp_operations.id', '=', 'mcp_export_sources.operation_id')
            ->where('mcp_operations.connection_id', $connection)->whereNull('mcp_operations.payload_pruned_at')
            ->when($existingOperationId !== null, fn ($query) => $query->where('mcp_operations.id', '!=', $existingOperationId))
            ->limit($this->limits->activePerConnection)->pluck('mcp_export_sources.operation_id');
        $artifacts = McpArtifact::query()->where('connection_id', $connection)
            ->where('state', '!=', ArtifactState::Purged->value)->limit($this->limits->activePerConnection)->pluck('id');
        if ($pending->count() >= $this->limits->activePerConnection || $artifacts->count() >= $this->limits->activePerConnection) {
            throw new OperationException(OperationFailure::LimitExceeded);
        }
    }
}
