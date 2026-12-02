<?php

namespace App\Services\Messaging\Welcome;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * When a late welcome should wait for the morning, or for Shabbat to end.
 *
 * A welcome that goes out a minute after sign-up is expected, whatever the
 * hour: the person is holding the phone. One that is late (held by a cap, a
 * retry or an outage) would arrive out of nowhere, so it waits out the night
 * and Shabbat in the operator's timezone.
 */
final class WelcomeQuietHours
{
    /** How late a send has to be before quiet hours apply to it. */
    public const LATE_AFTER_MINUTES = 15;

    /**
     * Null when now is fine; otherwise the moment the quiet period ends.
     *
     * @param  array<string, mixed>  $quiet  WelcomeSettings `quiet_hours`
     */
    public static function until(CarbonInterface $now, array $quiet): ?CarbonImmutable
    {
        if (($quiet['enabled'] ?? false) !== true) {
            return null;
        }

        $timezone = (string) ($quiet['timezone'] ?? 'Asia/Jerusalem');
        $moment = CarbonImmutable::instance($now)->setTimezone($timezone);
        $original = $moment;

        // Each step moves to the end of the period it is in, which can land in
        // the next one (Saturday night ends Shabbat inside the night window).
        for ($guard = 0; $guard < 4; $guard++) {
            $end = self::endOfShabbat($moment, $quiet) ?? self::endOfNight($moment, $quiet);
            if ($end === null) {
                break;
            }
            $moment = $end;
        }

        return $moment->equalTo($original) ? null : $moment->utc();
    }

    private static function endOfNight(CarbonImmutable $moment, array $quiet): ?CarbonImmutable
    {
        [$startHour, $startMinute] = self::time($quiet['night_start'] ?? '21:00');
        [$endHour, $endMinute] = self::time($quiet['night_end'] ?? '08:00');
        $start = $moment->setTime($startHour, $startMinute);
        $end = $moment->setTime($endHour, $endMinute);

        if ($start->lessThanOrEqualTo($end)) {
            // A window that does not cross midnight.
            return $moment->greaterThanOrEqualTo($start) && $moment->lessThan($end) ? $end : null;
        }

        if ($moment->greaterThanOrEqualTo($start)) {
            return $end->addDay();
        }

        return $moment->lessThan($end) ? $end : null;
    }

    private static function endOfShabbat(CarbonImmutable $moment, array $quiet): ?CarbonImmutable
    {
        if (($quiet['shabbat'] ?? false) !== true) {
            return null;
        }

        [$startHour, $startMinute] = self::time($quiet['shabbat_start'] ?? '16:00');
        [$endHour, $endMinute] = self::time($quiet['shabbat_end'] ?? '20:00');

        $friday = match ($moment->dayOfWeek) {
            CarbonInterface::FRIDAY => $moment,
            CarbonInterface::SATURDAY => $moment->subDay(),
            default => null,
        };
        if ($friday === null) {
            return null;
        }

        $start = $friday->setTime($startHour, $startMinute);
        $end = $friday->addDay()->setTime($endHour, $endMinute);

        return $moment->greaterThanOrEqualTo($start) && $moment->lessThan($end) ? $end : null;
    }

    /** @return array{0: int, 1: int} */
    private static function time(string $value): array
    {
        [$hour, $minute] = array_map('intval', explode(':', $value) + [0, 0]);

        return [$hour, $minute];
    }
}
