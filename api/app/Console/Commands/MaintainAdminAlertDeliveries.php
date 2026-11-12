<?php

namespace App\Console\Commands;

use App\Service\Admin\AdminAlertNotification;
use App\Service\Mcp\Observability\McpPrivateExecution;
use Illuminate\Console\Command;

final class MaintainAdminAlertDeliveries extends Command
{
    protected $signature = 'formy:admin-alert-deliveries-maintain {--limit=100}';

    protected $description = 'Recover bounded native operator notifications without retrying attempted sends';

    public function handle(McpPrivateExecution $privacy): int
    {
        $limit = filter_var($this->option('limit'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 1000]]);
        if ($limit === false) {
            $this->error('The limit must be an integer from 1 to 1000.');

            return self::INVALID;
        }
        $privacy->run(function () use ($limit): void {
            $counts = app(AdminAlertNotification::class)->maintain($limit);
            $this->line('Examined: '.$counts['examined'].'; uncertain: '.$counts['uncertain'].'; erased: '.$counts['erased'].'.');
        });

        return self::SUCCESS;
    }
}
