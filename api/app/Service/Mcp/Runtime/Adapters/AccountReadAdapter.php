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
use App\Service\Mcp\Runtime\McpReadSnapshots;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use stdClass;

final readonly class AccountReadAdapter implements McpReadAdapter
{
    public function __construct(
        private McpReadAccess $access,
        private McpStoredReadSource $sources,
        private McpReadSnapshots $snapshots,
        private MetadataProjector $projector,
    ) {
    }

    public function operation(): McpReadOperation
    {
        return McpReadOperation::Account;
    }

    public function ready(): bool
    {
        return $this->sources->supported();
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
        $userId = $credential->identifiers()['user_id'];
        $row = $this->sources->account($userId);

        return new McpReadResult($this->projector->account($this->snapshots->account($row), $userId));
    }
}
