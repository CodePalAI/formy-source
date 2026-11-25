<?php

namespace App\Console\Commands\Mcp;

use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OutboxDispatcher;
use App\Service\Mcp\Observability\McpPrivateExecution;
use Illuminate\Console\Command;

final class MaintainMcpOperations extends Command
{
    protected $signature = 'mcp:operations:maintain {--limit=100 : Maximum records per maintenance phase (1-500)}';

    protected $description = 'Recover fenced MCP leases, expire approvals, prune retained content and dispatch committed intents.';

    public function handle(McpPrivateExecution $privacy): int
    {
        $status = self::FAILURE;
        $privacy->run(function () use (&$status): void {
            $limit = $this->option('limit');
            if (! is_string($limit) || ! preg_match('/\A[1-9][0-9]{0,2}\z/', $limit) || (int) $limit > 500) {
                $this->error('The limit must be an integer from 1 to 500.');
                $status = self::INVALID;

                return;
            }
            $counts = app(OperationMaintenance::class)->run((int) $limit);
            $counts['dispatched'] = app(OutboxDispatcher::class)->dispatch((int) $limit);
            $this->line(json_encode($counts, JSON_THROW_ON_ERROR));
            $status = self::SUCCESS;
        });

        return $status;
    }
}
