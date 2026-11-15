<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use stdClass;

interface McpReadAdapter
{
    public function operation(): McpReadOperation;

    public function ready(): bool;

    public function discoverable(McpCredentialContext $credential): bool;

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization;

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult;
}
