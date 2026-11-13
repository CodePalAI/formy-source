<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadResult;
use stdClass;

final readonly class ContextReadAdapter implements McpReadAdapter
{
    public function __construct(private McpReadAccess $access, private MetadataProjector $projector)
    {
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Context;
    }

    public function ready(): bool
    {
        return true;
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->access->permits($this->operation(), $credential);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        $this->access->assertPermits($this->operation(), $credential);

        return new McpOperationAuthorization([McpAuthorizationTarget::account()]);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        $selection = $credential->grants()->selection();
        $selection['account_grants'] = array_values(array_intersect($selection['account_grants'], $credential->scopeCeiling()));
        foreach ($selection['workspaces'] as &$workspace) {
            $workspace['grants'] = array_values(array_intersect($workspace['grants'], $credential->scopeCeiling()));
        }
        unset($workspace);
        $selection['workspaces'] = array_values(array_filter($selection['workspaces'], static fn (array $workspace): bool => $workspace['grants'] !== []));

        return new McpReadResult($this->projector->context($credential->identifiers(), $selection));
    }
}
