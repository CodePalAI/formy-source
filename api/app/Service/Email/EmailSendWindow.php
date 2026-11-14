<?php

namespace App\Service\Email;

use Illuminate\Support\Carbon;

/**
 * When it is acceptable to send a non-transactional email.
 *
 * Three rules, in increasing order of how badly getting them wrong reflects on
 * the product: night-time quiet hours, Shabbat, and the major festivals. For an
 * Israeli audience the second is not a nicety — a marketing email arriving at
 * 20:00 on Friday is read as not knowing who your customers are.
 *
 * A blocked step is never dropped, only rolled forward. The alternative — skip
 * the send — means a dunning notice or an activation nudge silently disappears
 * because it happened to come due on a Saturday, which is a worse failure than
 * arriving a few hours late.
 *
 * Transactional mail is exempt everywhere. A password reset at 03:00 is the
 * whole point of a password reset at 03:00.
 *
 * A fresh reaction is exempt from quiet hours only. A welcome sent a minute
 * after somebody signs up at 21:09 reaches a person who is awake and looking
 * at the product; held until 08:00 it reads as a form letter about something
 * they finished the night before. {@see ContactPolicy::isFreshReaction()}
 * decides what counts as fresh, and {@see forFreshReaction()} lifts the quiet
 * hours. Shabbat and the festivals still apply, because the reason for those
 * holds is the day itself and not whether the person is awake.
 *
 * Times come from real sunset calculations for Jerusalem rather than a fixed
 * clock, because "Friday evening" moves by nearly two hours across the year.
 * PHP's date extension does this; no dependency is required.
 */
class EmailSendWindow
{
    private const JERUSALEM_LAT = 31.7683;
    private const JERUSALEM_LNG = 35.2137;

    /**
     * Candle-lighting is 18 minutes before sunset in most of the world, but
     * Jerusalem keeps 40 and a few communities keep 30. Configurable because
     * the difference decides whether a Friday-evening email lands before or
     * after Shabbat comes in for part of the audience, and erring early costs
     * nothing — the send resumes on Saturday night either way.
     */
    private const CANDLE_LIGHTING_MINUTES = 18;

    /** Nightfall, after which Shabbat has ended. Conservative by a few minutes. */
    private const NIGHTFALL_MINUTES = 42;

    /**
     * Can this category be sent right now?
     */
    public function isOpen(string $category, ?Carbon $at = null, array $overrides = []): bool
    {
        return $this->blockReason($category, $at, $overrides) === null;
    }

    /**
     * Why sending is closed right now, or null if it is open.
     */
    public function blockReason(string $category, ?Carbon $at = null, array $overrides = []): ?string
    {
        if (! $this->applies($category)) {
            return null;
        }

        $at = ($at ?? now())->copy()->setTimezone($this->timezone());

        if ($this->isShabbat($at)) {
            return 'shabbat';
        }

        if ($this->isFestival($at)) {
            return 'holiday';
        }

        if ($this->inQuietHours($at, $overrides)) {
            return 'quiet_hours';
        }

        return null;
    }

    /**
     * The next moment this category may be sent.
     *
     * Steps forward in 15-minute increments rather than solving for the
     * boundary. The windows overlap — Shabbat ending inside quiet hours is
     * routine — and closed-form arithmetic across three overlapping rules is
     * where the off-by-one lives. A bounded scan is slower in a way nothing can
     * measure and correct in a way that is obvious to read.
     */
    public function nextOpening(string $category, ?Carbon $at = null, array $overrides = []): Carbon
    {
        $cursor = ($at ?? now())->copy()->setTimezone($this->timezone());

        // Four days covers the worst case by a wide margin: a two-day festival
        // running into Shabbat, plus a night.
        $limit = $cursor->copy()->addDays(4);

        while ($cursor->lessThan($limit)) {
            if ($this->blockReason($category, $cursor, $overrides) === null) {
                return $cursor;
            }

            $cursor->addMinutes(15);
        }

        // Refusing to loop forever matters more than being right here; a send
        // that is four days late still beats a scheduler that never returns.
        return $cursor;
    }

    /**
     * The overrides to use for a reply to something the person just did.
     *
     * Lifts the system quiet hours and nothing else: Shabbat and festival
     * checks never read these overrides. An operator who gave this journey its
     * own quiet hours made that choice for this journey on purpose, so those
     * hours stay.
     */
    public function forFreshReaction(array $overrides = []): array
    {
        if (($overrides['enabled'] ?? true) && isset($overrides['start'], $overrides['end'])) {
            return $overrides;
        }

        return ['enabled' => false] + $overrides;
    }

    /**
     * Whether the window applies at all.
     *
     * Only lifecycle and marketing are held back. Transactional and operational
     * mail is either something the recipient is waiting for or something we
     * send ourselves.
     */
    public function applies(string $category): bool
    {
        return in_array($category, config('email.send_window.categories', ['lifecycle', 'marketing']), true);
    }

    /**
     * Friday candle-lighting through Saturday nightfall.
     */
    public function isShabbat(Carbon $at): bool
    {
        if (! config('email.send_window.shabbat', true)) {
            return false;
        }

        if ($at->dayOfWeek === Carbon::FRIDAY) {
            return $at->greaterThanOrEqualTo($this->sunset($at)->subMinutes($this->candleLightingMinutes()));
        }

        if ($at->dayOfWeek === Carbon::SATURDAY) {
            return $at->lessThan($this->sunset($at)->addMinutes(self::NIGHTFALL_MINUTES));
        }

        return false;
    }

    /**
     * The days on which work is forbidden, treated like Shabbat.
     *
     * Deliberately only the biblical festivals. Chanukah and Purim are working
     * days and suppressing mail on them would be wrong; Yom Kippur and the
     * first day of Pesach are not.
     *
     * Guarded by an extension check because ext/calendar, while near-universal,
     * is not guaranteed. Without it the festival rule degrades to "off" rather
     * than taking the whole send pipeline down — Shabbat, which is the case
     * that recurs weekly, is computed from ext/date and always available.
     */
    public function isFestival(Carbon $at): bool
    {
        if (! config('email.send_window.holidays', true) || ! extension_loaded('calendar')) {
            return false;
        }

        $sunset = $this->sunset($at);
        $festivals = $this->festivalDays();

        // The current festival ends at nightfall, not at the candle-lighting
        // boundary that starts the next day. Consecutive festivals overlap.
        if (in_array($this->hebrewDate($at), $festivals, true)
            && $at->lessThan($sunset->copy()->addMinutes(self::NIGHTFALL_MINUTES))) {
            return true;
        }

        return $at->greaterThanOrEqualTo($sunset->subMinutes($this->candleLightingMinutes()))
            && in_array($this->hebrewDate($at->copy()->addDay()), $festivals, true);
    }

    private function inQuietHours(Carbon $at, array $overrides = []): bool
    {
        // An automation may opt out of the window entirely. This needs its own
        // key because `??` cannot tell "not configured, inherit the global
        // window" from "deliberately no quiet hours" — both arrive as null.
        if (array_key_exists('enabled', $overrides) && ! $overrides['enabled']) {
            return false;
        }

        $start = $overrides['start'] ?? config('email.send_window.quiet_start', 21);
        $end = $overrides['end'] ?? config('email.send_window.quiet_end', 8);

        if ($start === null || $end === null) {
            return false;
        }

        $hour = $at->hour;

        // The window wraps midnight, which is the normal case: 21:00 to 08:00
        // is "not overnight", and comparing it as a simple range would invert
        // the meaning and only ever send at night.
        return $start > $end
            ? ($hour >= $start || $hour < $end)
            : ($hour >= $start && $hour < $end);
    }

    /**
     * Clamped rather than trusted: a misconfigured 0 would send right up to
     * sunset, and anything past two hours is not a stringency, it is a typo
     * that quietly swallows most of Friday.
     */
    private function candleLightingMinutes(): int
    {
        $minutes = (int) config('email.send_window.candle_lighting_minutes', self::CANDLE_LIGHTING_MINUTES);

        return max(0, min(120, $minutes)) ?: self::CANDLE_LIGHTING_MINUTES;
    }

    private function sunset(Carbon $at): Carbon
    {
        $info = date_sun_info(
            $at->copy()->startOfDay()->addHours(12)->getTimestamp(),
            self::JERUSALEM_LAT,
            self::JERUSALEM_LNG,
        );

        if (! is_array($info) || ! is_int($info['sunset'] ?? null)) {
            // Polar edge cases cannot happen in Jerusalem, but a false here
            // would otherwise become a TypeError inside a queue worker.
            return $at->copy()->setTime(18, 0);
        }

        return Carbon::createFromTimestamp($info['sunset'], $this->timezone());
    }

    /**
     * @return array{0: int, 1: int} Hebrew month and day.
     */
    private function hebrewDate(Carbon $at): array
    {
        $parts = explode('/', jdtojewish(gregoriantojd($at->month, $at->day, $at->year)));

        return [(int) $parts[0], (int) $parts[1]];
    }

    /**
     * Month/day pairs in the Hebrew calendar.
     *
     * Month numbering follows PHP's, which counts from Tishrei. Only the first
     * and last days of the multi-day festivals are listed: chol hamoed is a
     * working period and mail is normal.
     */
    private function festivalDays(): array
    {
        return [
            [1, 1], [1, 2],   // Rosh Hashanah
            [1, 10],          // Yom Kippur
            [1, 15], [1, 22], // Sukkot, Shmini Atzeret
            [8, 15], [8, 21], // Pesach, first and seventh
            [10, 6],          // Shavuot
        ];
    }

    private function timezone(): string
    {
        return config('email.send_window.timezone', 'Asia/Jerusalem');
    }
}
