<?php

namespace App\Service\Mcp\Control;

use App\Service\Mcp\Auth\McpAuthoritySnapshot;
use Carbon\CarbonImmutable;

/** DB0 discovery data only; live authority and the locked source must still be checked. */
final readonly class McpCancellationTarget
{
    public function __construct(
        public string $operationId,
        public string $operationType,
        public int $operationVersion,
        public int $schemaVersion,
        public CancellationProofMode $mode,
        public string $bindingHash,
        public string $proposalHash,
        public string $requirementsHash,
        public NativeCancellationRoot|CompletedExportCancellationRoot $root,
        public CarbonImmutable $expiresAt,
        public CarbonImmutable $retainUntil,
        public McpAuthoritySnapshot $snapshot,
    ) {
    }
}
