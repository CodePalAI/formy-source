<?php

namespace App\Service\Admin;

use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * How long an admin-granted plan lasts, expressed the way a moderator thinks
 * about it — "1 month", "2 weeks", "15 days" — rather than as a bare day count.
 *
 * The unit is kept instead of being normalised to days at creation time,
 * because a month is not 30 days. A grant made on 31 January for "one month"
 * has to end on 28 February, and one made on 1 March has to end on 1 April;
 * flattening both to `addDays(30)` quietly hands one user a shorter gift than
 * the other and makes the email ("one month free") disagree with the date the
 * access actually lapses.
 */
final class GrantDuration
{
    public const UNIT_DAY = 'day';

    public const UNIT_WEEK = 'week';

    public const UNIT_MONTH = 'month';

    /**
     * Largest grant we will write per unit. These are guard rails against a
     * typo in the backoffice ("120" months instead of 12) turning into a
     * decade of free access, not a product limit — raise them freely.
     */
    private const MAX_AMOUNT = [
        self::UNIT_DAY => 365,
        self::UNIT_WEEK => 52,
        self::UNIT_MONTH => 24,
    ];

    public function __construct(
        public readonly int $amount,
        public readonly string $unit,
    ) {
        if (!in_array($this->unit, self::units(), true)) {
            throw new \InvalidArgumentException("Unknown grant duration unit [{$this->unit}].");
        }

        if ($this->amount < 1) {
            throw new \InvalidArgumentException('A grant duration must be at least 1.');
        }
    }

    /**
     * Build a duration for a *new* grant, enforcing the per-unit guard rails.
     *
     * Separate from the constructor on purpose: already-persisted grants must
     * stay readable even if the caps move, so {@see self::fromStorage()} skips
     * this check.
     *
     * @throws \InvalidArgumentException when the amount exceeds the unit's cap
     */
    public static function make(int $amount, string $unit): self
    {
        $duration = new self($amount, $unit);

        if ($amount > self::maxAmount($unit)) {
            throw new \InvalidArgumentException(
                "A grant of {$amount} {$unit}(s) exceeds the maximum of " . self::maxAmount($unit) . '.'
            );
        }

        return $duration;
    }

    /**
     * @return array<int, string>
     */
    public static function units(): array
    {
        return [self::UNIT_DAY, self::UNIT_WEEK, self::UNIT_MONTH];
    }

    public static function maxAmount(string $unit): int
    {
        return self::MAX_AMOUNT[$unit] ?? 0;
    }

    /**
     * The default a moderator gets when they open the grant dialog: one month.
     */
    public static function default(): self
    {
        return new self(1, self::UNIT_MONTH);
    }

    /**
     * A plain day count, for the callers that still think in days (the
     * `pro-grant:activate` command, the admin self-serve tier switch).
     */
    public static function days(int $days): self
    {
        return new self($days, self::UNIT_DAY);
    }

    /**
     * Coerce whatever a caller has into a duration: a day count, or an
     * already-built duration.
     */
    public static function wrap(self|int $duration): self
    {
        return $duration instanceof self ? $duration : self::days($duration);
    }

    /**
     * Rebuild from persisted columns, tolerating rows written before the unit
     * existed (they only ever held days).
     */
    public static function fromStorage(?int $amount, ?string $unit, ?int $fallbackDays = null): self
    {
        $unit = in_array($unit, self::units(), true) ? $unit : self::UNIT_DAY;

        return new self(max(1, $amount ?? $fallbackDays ?? 1), $unit);
    }

    /**
     * Push a date forward by this duration.
     */
    public function addTo(CarbonInterface $date): CarbonInterface
    {
        $next = $date->copy();

        return match ($this->unit) {
            self::UNIT_MONTH => $next->addMonthsNoOverflow($this->amount),
            self::UNIT_WEEK => $next->addWeeks($this->amount),
            default => $next->addDays($this->amount),
        };
    }

    /**
     * The duration in whole days, measured from `$from` so month lengths are
     * real. Only used for the legacy `number_of_days` column and for copy that
     * still counts days.
     */
    public function inDays(?CarbonInterface $from = null): int
    {
        $from = $from ? $from->copy() : Carbon::now();

        return (int) round($from->diffInDays($this->addTo($from), true));
    }

    /**
     * Translated, pluralised label — "חודש", "חודשיים", "3 חודשים".
     */
    public function label(?string $locale = null): string
    {
        return trans_choice(
            'messages.plan_grant.duration.' . $this->unit,
            $this->amount,
            ['count' => $this->amount],
            $locale,
        );
    }

    /**
     * @return array{amount: int, unit: string}
     */
    public function toArray(): array
    {
        return ['amount' => $this->amount, 'unit' => $this->unit];
    }
}
