<?php

namespace App\Logging;

use Illuminate\Log\Logger;

final class RedactMcpLogs
{
    public function __invoke(Logger $logger): void
    {
        $logger->pushProcessor(new McpLogProcessor());
    }
}
