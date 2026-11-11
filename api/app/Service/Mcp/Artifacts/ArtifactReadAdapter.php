<?php

namespace App\Service\Mcp\Artifacts;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Exports\ExportDiscovery;
use App\Service\Mcp\Exports\ExportReadiness;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadResult;
use stdClass;

final readonly class ArtifactReadAdapter implements McpReadAdapter
{
    public function __construct(private McpArtifactAccess $access, private ExportReadiness $readiness, private ExportDiscovery $discovery)
    {
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Artifact;
    }

    public function ready(): bool
    {
        return $this->readiness->ready();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->ready() && $this->discovery->allowed($credential);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        return $this->access->authorize($credential, $arguments->artifact_id);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        return new McpReadResult($this->access->metadata($credential, $arguments->artifact_id));
    }
}
