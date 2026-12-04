<?php

namespace App\Service\Forms;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use InvalidArgumentException;

class CreatorReturnReportWindow
{
    public readonly CarbonImmutable $from;
    public readonly CarbonImmutable $to;
    public readonly CarbonImmutable $asOf;
    public readonly CarbonImmutable $historyFrom;

    public function __construct(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf, CarbonInterface $historyFrom)
    {
        $this->from = CarbonImmutable::instance($from)->utc();
        $this->to = CarbonImmutable::instance($to)->utc();
        $this->asOf = CarbonImmutable::instance($asOf)->utc();
        $this->historyFrom = CarbonImmutable::instance($historyFrom)->utc();

        if ($this->historyFrom->greaterThan($this->from) || !$this->from->lessThan($this->to)
            || $this->to->greaterThan($this->asOf) || $this->asOf->greaterThan(now())
            || $this->from->diffInSeconds($this->to) > 93 * 86400
            || $this->historyFrom->diffInSeconds($this->asOf) > 366 * 86400) {
            throw new InvalidArgumentException('Require history-from <= from < to <= as-of <= now, at most 93 activation-cohort days and 366 observation days from history-from.');
        }
        foreach ([$from, $to, $asOf, $historyFrom] as $bound) {
            if ($bound->format('u') !== '000000') {
                throw new InvalidArgumentException('Bounds require whole seconds.');
            }
        }
    }

    public static function timestamp(mixed $raw): CarbonImmutable
    {
        try {
            return ActivationReportWindow::timestamp($raw);
        } catch (InvalidArgumentException) {
            throw new InvalidArgumentException('Every bound requires a valid RFC3339 calendar timestamp with whole seconds and timezone.');
        }
    }
}
