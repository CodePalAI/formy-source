<?php

namespace App\Console\Commands\Formy;

use App\Service\Reports\CohortRules;
use App\Service\Reports\SigningReportDataset;
use Illuminate\Console\Command;
use InvalidArgumentException;

/**
 * Prints the aggregate dataset behind the signing data report as one JSON
 * document, and nothing else, so infra/prod-readonly can relay it. Read-only:
 * every query runs in one read-only snapshot. Run it against production only
 * as docs/reports/README.md describes, after the owner approves the run.
 */
class SigningReportDatasetCommand extends Command
{
    protected $signature = 'formy:signing-report-dataset
        {--slug= : The report slug, one of reports.signing.approved_editions, e.g. signing-2027-q1}
        {--from= : First day of the period, YYYY-MM-DD in Israel time}
        {--to= : The day after the period, YYYY-MM-DD in Israel time, not after today}
        {--min-workspaces= : Raise the workspaces every published cell needs (never lower)}
        {--min-events= : Raise the events every published event cell needs (never lower)}
        {--pretty : Indent the JSON}';

    protected $description = 'Print the signing report dataset: aggregates only, small cells suppressed, read-only';

    public function handle(SigningReportDataset $report): int
    {
        try {
            $rules = CohortRules::fromConfig(
                $this->positiveIntOption('min-workspaces'),
                $this->positiveIntOption('min-events'),
            );
            $dataset = $report->build(
                (string) $this->option('slug'),
                (string) $this->option('from'),
                (string) $this->option('to'),
                $rules,
            );
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }

        $flags = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR
            | ($this->option('pretty') ? JSON_PRETTY_PRINT : 0);
        $this->line(json_encode($dataset, $flags));

        return self::SUCCESS;
    }

    private function positiveIntOption(string $name): ?int
    {
        $value = $this->option($name);
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_string($value) || !preg_match('/^[1-9]\d{0,6}$/D', $value)) {
            throw new InvalidArgumentException("--{$name} must be a positive whole number.");
        }

        return (int) $value;
    }
}
