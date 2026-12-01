<?php

namespace App\Console\Commands\Formy;

use App\Service\Forms\CreatorReturnReport;
use App\Service\Forms\CreatorReturnReportWindow;
use Illuminate\Console\Command;
use InvalidArgumentException;

class CreatorReturnReportCommand extends Command
{
    protected $signature = 'formy:creator-return
        {--from= : Inclusive first-observed-activation timestamp, RFC3339 with seconds and timezone}
        {--to= : Exclusive first-observed-activation timestamp, RFC3339 with seconds and timezone}
        {--as-of= : Observation cutoff, RFC3339 with seconds and timezone}
        {--history-from= : Inclusive candidate-evidence start, RFC3339 with seconds and timezone}';

    protected $description = 'Print bounded aggregate creator return from distinct completed responses, not visitor cookies';

    public function handle(CreatorReturnReport $report): int
    {
        try {
            $result = $report->report(...array_map(
                fn ($option) => CreatorReturnReportWindow::timestamp($this->option($option)),
                ['from', 'to', 'as-of', 'history-from'],
            ));
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }
        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }
}
