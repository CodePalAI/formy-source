<?php

namespace App\Console\Commands;

use App\Service\Revenue\CheckoutEvidenceReport as Report;
use DateTimeImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use InvalidArgumentException;
use RuntimeException;

class CheckoutEvidenceReport extends Command
{
    protected $signature = 'formy:checkout-evidence
        {--from= : Inclusive request timestamp, RFC3339 with seconds and timezone}
        {--to= : Exclusive request timestamp, RFC3339 with seconds and timezone}
        {--unresolved-hours=24 : Minimum age for unresolved opened observations; not abandonment}';

    protected $description = 'Print bounded local checkout observations and trusted original-record links; never fetch or mutate billing';

    public function handle(Report $report): int
    {
        try {
            $hours = $this->option('unresolved-hours');
            if (!is_string($hours) || !ctype_digit($hours)) {
                throw new InvalidArgumentException('Unresolved hours must be an integer from 1 to 720.');
            }
            $result = $report->report($this->timestamp('from'), $this->timestamp('to'), (int) $hours);
        } catch (InvalidArgumentException|RuntimeException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }
        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }

    private function timestamp(string $option): Carbon
    {
        $raw = $this->option($option);
        if (!is_string($raw)
            || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/D', $raw)) {
            throw new InvalidArgumentException('Both bounds require RFC3339 timestamps with seconds and timezone.');
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP', $raw);
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            throw new InvalidArgumentException('Bounds must be valid calendar timestamps.');
        }

        return Carbon::instance($date)->utc();
    }
}
