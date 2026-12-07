<?php

namespace App\Service\CashCow;

use Carbon\CarbonImmutable;
use Throwable;

/**
 * The date formats CashCow speaks, read into one shape.
 *
 * CashCow is a .NET shop and every surface it exposes picks a different
 * serialisation: `signed_request.date` is .NET ticks, AppMarket events carry
 * `/Date(1407966419361)/`, the REST API answers `2022-04-28T11:43:27.777` with no
 * offset (its 2015 samples were `+03:00`, Israel time), and merchant webhooks say
 * `03/23/2023 13:49`. Anything without an explicit offset is read as Israel
 * time, because that is the only zone CashCow operates in.
 */
final class CashCowDates
{
    public const ZONE = 'Asia/Jerusalem';

    /** Ticks between 0001-01-01 and the Unix epoch. */
    private const TICKS_AT_EPOCH = 621_355_968_000_000_000;

    private const TICKS_PER_SECOND = 10_000_000;

    /**
     * Both readings of a .NET tick count: as UTC, and as Israel wall-clock time.
     *
     * CashCow does not say which one it sends, and the difference (two or
     * three hours) is larger than any sensible freshness window, so a caller
     * checking freshness has to try both.
     *
     * @return array{utc: CarbonImmutable, israel: CarbonImmutable}|null
     */
    public static function fromTicks(string|int $ticks): ?array
    {
        $ticks = is_int($ticks) ? (string) $ticks : trim($ticks);

        if (! preg_match('/^\d{15,19}$/', $ticks)) {
            return null;
        }

        $value = (int) $ticks;

        if ($value <= self::TICKS_AT_EPOCH) {
            return null;
        }

        $seconds = intdiv($value - self::TICKS_AT_EPOCH, self::TICKS_PER_SECOND);
        $utc = CarbonImmutable::createFromTimestampUTC($seconds);

        $israel = CarbonImmutable::createFromFormat(
            'Y-m-d H:i:s',
            $utc->format('Y-m-d H:i:s'),
            self::ZONE,
        );

        return [
            'utc' => $utc,
            'israel' => $israel instanceof CarbonImmutable ? $israel->utc() : $utc,
        ];
    }

    /** The inverse of {@see fromTicks()} for UTC, used to build fixtures. */
    public static function toTicks(CarbonImmutable $moment): string
    {
        return (string) ($moment->utc()->getTimestamp() * self::TICKS_PER_SECOND + self::TICKS_AT_EPOCH);
    }

    /** Any CashCow date, or null when it is not one. Always returned in UTC. */
    public static function parse(mixed $value): ?CarbonImmutable
    {
        if (! is_string($value) && ! is_int($value)) {
            return null;
        }

        $text = trim((string) $value);

        if ($text === '') {
            return null;
        }

        if (preg_match('~^/?Date\((-?\d{1,15})([+-]\d{4})?\)/?$~', str_replace('\\', '', $text), $match)) {
            return CarbonImmutable::createFromTimestampMsUTC((int) $match[1]);
        }

        if (preg_match('~^(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$~', $text, $match)) {
            // Merchant webhooks: month first, as .NET's invariant culture writes it.
            return self::safely(fn () => CarbonImmutable::create(
                (int) $match[3],
                (int) $match[1],
                (int) $match[2],
                (int) ($match[4] ?? 0),
                (int) ($match[5] ?? 0),
                (int) ($match[6] ?? 0),
                self::ZONE,
            )?->utc());
        }

        if (preg_match('/^\d{4}-\d{2}-\d{2}/', $text)) {
            $hasOffset = (bool) preg_match('/(Z|[+-]\d{2}:?\d{2})$/', $text);

            return self::safely(fn () => ($hasOffset
                ? CarbonImmutable::parse($text)
                : CarbonImmutable::parse($text, self::ZONE))->utc());
        }

        return null;
    }

    private static function safely(callable $build): ?CarbonImmutable
    {
        try {
            $result = $build();

            return $result instanceof CarbonImmutable ? $result : null;
        } catch (Throwable) {
            return null;
        }
    }
}
