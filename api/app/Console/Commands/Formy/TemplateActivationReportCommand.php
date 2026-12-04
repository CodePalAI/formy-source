<?php

namespace App\Console\Commands\Formy;

use App\Service\Forms\TemplateActivationReport;
use DateTimeImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use InvalidArgumentException;

class TemplateActivationReportCommand extends Command
{
    protected $signature = 'formy:template-activation
        {--from= : Inclusive signup timestamp, RFC3339 with seconds and timezone}
        {--to= : Exclusive signup timestamp, RFC3339 with seconds and timezone}
        {--as-of= : Observation cutoff, RFC3339 with seconds and timezone}';

    protected $description = 'Print bounded aggregate template activation evidence from local records only';

    public function handle(TemplateActivationReport $report): int
    {
        try {
            $result = $report->report($this->timestamp('from'), $this->timestamp('to'), $this->timestamp('as-of'));
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }
        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }

    private function timestamp(string $option): Carbon
    {
        $raw = $this->option($option);
        if (!is_string($raw) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/D', $raw)) {
            throw new InvalidArgumentException('All three bounds require RFC3339 timestamps with seconds and timezone.');
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP', $raw);
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            throw new InvalidArgumentException('Bounds must be valid calendar timestamps.');
        }

        return Carbon::instance($date)->utc();
    }
}
