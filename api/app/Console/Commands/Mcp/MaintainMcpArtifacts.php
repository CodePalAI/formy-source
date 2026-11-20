<?php

namespace App\Console\Commands\Mcp;

use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpExportSource;
use App\Service\Mcp\Artifacts\ArtifactMaintenance;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

final class MaintainMcpArtifacts extends Command
{
    protected $signature = 'mcp:artifacts:maintain {--limit=100 : Maximum records per cleanup phase (1-100)}';

    protected $description = 'Erase expired MCP export snapshots and retry fixed-key private artifact cleanup.';

    public function handle(McpPrivateExecution $privacy): int
    {
        $status = self::FAILURE;
        $privacy->run(function () use (&$status): void {
            $limit = $this->option('limit');
            if (! is_string($limit) || ! preg_match('/\A[1-9][0-9]{0,2}\z/', $limit) || (int) $limit > 100) {
                $this->error('The limit must be an integer from 1 to 100.');
                $status = self::INVALID;

                return;
            }
            if (DB::transactionLevel() !== 0) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $counts = ['sources' => 0, 'artifacts' => 0];
            if (McpExportSource::query()->exists() || McpArtifact::query()->exists()) {
                $counts = app(ArtifactMaintenance::class)->run((int) $limit);
            }
            $this->line(json_encode($counts, JSON_THROW_ON_ERROR));
            $status = self::SUCCESS;
        });

        return $status;
    }
}
