<?php

namespace App\Service\Mcp\Auth;

use App\Models\AdminAuditLog;
use App\Models\Mcp\McpConnection;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\RequestContext;

final class McpAudit
{
    public static function connection(string $action, McpConnection $connection, ?string $familyId = null): void
    {
        AuditLogger::record('mcp.'.$action, [
            'actor' => $connection->user,
            'category' => AdminAuditLog::CATEGORY_SECURITY,
            'context' => RequestContext::empty(),
            'target' => McpConnection::class,
            'target_id' => $connection->id,
            'meta' => array_filter([
                'connection_id' => $connection->id,
                'client_id' => $connection->client_id,
                'consent_version' => $connection->consent_version,
                'family_id' => $familyId,
            ], fn ($value) => $value !== null),
        ]);
    }
}
