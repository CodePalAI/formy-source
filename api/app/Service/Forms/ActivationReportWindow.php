<?php

namespace App\Service\Forms;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use DateTimeImmutable;
use InvalidArgumentException;

class ActivationReportWindow
{
    public readonly CarbonImmutable $from;
    public readonly CarbonImmutable $to;
    public readonly CarbonImmutable $asOf;

    public function __construct(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf)
    {
        $this->from = CarbonImmutable::instance($from)->utc();
        $this->to = CarbonImmutable::instance($to)->utc();
        $this->asOf = CarbonImmutable::instance($asOf)->utc();

        if (!$this->from->lessThan($this->to) || $this->to->greaterThan($this->asOf)
            || $this->asOf->greaterThan(now())
            || $this->from->diffInSeconds($this->to) > 93 * 86400
            || $this->from->diffInSeconds($this->asOf) > 366 * 86400) {
            throw new InvalidArgumentException('Require from < to <= as-of <= now, at most 93 signup days and 366 observation days.');
        }
        foreach ([$from, $to, $asOf] as $bound) {
            if ($bound->format('u') !== '000000') {
                throw new InvalidArgumentException('Bounds require whole seconds.');
            }
        }
    }

    public static function timestamp(mixed $raw): CarbonImmutable
    {
        if (!is_string($raw) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/D', $raw)) {
            throw new InvalidArgumentException('All three bounds require RFC3339 timestamps with seconds and timezone.');
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP', $raw);
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            throw new InvalidArgumentException('Bounds must be valid calendar timestamps.');
        }

        return CarbonImmutable::instance($date)->utc();
    }

    public static function databaseTime(CarbonInterface $time): CarbonImmutable
    {
        return CarbonImmutable::instance($time)->setTimezone(config('app.timezone', 'UTC'));
    }
}
