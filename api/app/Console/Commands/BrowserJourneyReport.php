<?php

namespace App\Console\Commands;

use App\Service\Audit\BrowserJourneyReport as Report;
use Illuminate\Console\Command;
use InvalidArgumentException;

class BrowserJourneyReport extends Command
{
    protected $signature = 'formy:browser-journeys
        {--from= : Inclusive observation timestamp, RFC3339 with seconds and timezone}
        {--to= : Exclusive observation timestamp, RFC3339 with seconds and timezone}
        {--history-from= : Inclusive identity/lookback timestamp; defaults to from, at most 90 days before to}
        {--idle-minutes=30 : Declared entry inactivity threshold, not a provider session}
        {--max-span-hours=24 : Maximum modeled observation span}
        {--row-limit=50000 : Fail rather than truncate when extraction exceeds this limit, maximum 100000}
        {--high-water-id= : Optional prior audit high-water ID for repeatable bounded extraction}';

    protected $description = 'Print aggregate local browser observations without inferring anonymous identity or conversion';

    public function handle(Report $report): int
    {
        try {
            if (!is_string($this->option('from')) || !is_string($this->option('to'))) {
                throw new InvalidArgumentException('Both --from and --to are required.');
            }
            $result = $report->report(
                $this->option('from'),
                $this->option('to'),
                $this->option('history-from'),
                $this->integer('idle-minutes'),
                $this->integer('max-span-hours'),
                $this->integer('row-limit'),
                $this->option('high-water-id') === null ? null : $this->integer('high-water-id'),
            );
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }
        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }

    private function integer(string $option): int
    {
        $raw = $this->option($option);
        if (!is_string($raw) || !preg_match('/^(?:0|[1-9]\d*)$/D', $raw)
            || filter_var($raw, FILTER_VALIDATE_INT) === false) {
            throw new InvalidArgumentException('--'.$option.' must be a nonnegative integer.');
        }

        return (int) $raw;
    }
}
