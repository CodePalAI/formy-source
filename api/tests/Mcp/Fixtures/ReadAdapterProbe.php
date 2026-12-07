<?php

namespace Tests\Mcp\Fixtures;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadResult;
use Closure;
use stdClass;

final readonly class ReadAdapterProbe implements McpReadAdapter
{
    public function __construct(private McpReadAdapter $delegate, private Closure $probe)
    {
    }

    public function operation(): McpReadOperation
    {
        return $this->delegate->operation();
    }

    public function ready(): bool
    {
        return $this->delegate->ready();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->delegate->discoverable($credential);
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        return $this->delegate->authorize($credential, $arguments);
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        return ($this->probe)($this->delegate->read($credential, $arguments, $authorization));
    }
}
