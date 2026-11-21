<?php

namespace App\Console\Commands;

use App\Service\PaddleCheckoutFunnel as FunnelService;
use Illuminate\Console\Command;

class PaddleCheckoutFunnel extends Command
{
    protected $signature = 'formy:paddle-checkout-funnel {--days=60 : Lookback window, 1-180 days}';

    protected $description = 'Read Paddle transaction-status diagnostics; not checkout sessions, conversion or retained revenue';

    public function handle(FunnelService $service): int
    {
        $days = max(1, min((int) $this->option('days'), 180));
        $this->line(json_encode($service->report($days), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return Command::SUCCESS;
    }
}
