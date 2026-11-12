<?php

namespace App\Service\Mcp\Observability;

use LogicException;

final class McpQueuePayloadRejected extends LogicException
{
    public function __construct()
    {
        parent::__construct('MCP queue payload does not match its private execution contract.');
    }
}
