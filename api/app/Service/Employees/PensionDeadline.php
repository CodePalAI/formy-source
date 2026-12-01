<?php

namespace App\Service\Employees;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * The pension form is due by the 28th of the month (configurable).
 *
 * With a start date: the 28th of the month the hire starts, or of the next
 * month when they start after the 28th. Without one: the next 28th from
 * today (today included).
 */
final class PensionDeadline
{
    public static function dueDay(): int
    {
        return max(1, min(28, (int) config('employees.pension.due_day', 28)));
    }

    public static function for(?CarbonInterface $startDate, ?CarbonInterface $today = null): CarbonImmutable
    {
        $today = CarbonImmutable::instance($today ?? now())->startOfDay();
        $base = $startDate !== null ? CarbonImmutable::instance($startDate)->startOfDay() : $today;
        $due = $base->startOfMonth()->setDay(self::dueDay());

        return $base->greaterThan($due) ? $base->startOfMonth()->addMonthNoOverflow()->setDay(self::dueDay()) : $due;
    }

    /** Whole days from today to the due date; negative when overdue. */
    public static function daysLeft(CarbonInterface $due, ?CarbonInterface $today = null): int
    {
        $today = CarbonImmutable::instance($today ?? now())->startOfDay();

        return (int) $today->diffInDays(CarbonImmutable::instance($due)->startOfDay(), false);
    }
}
