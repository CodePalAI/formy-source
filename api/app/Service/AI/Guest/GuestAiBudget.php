<?php

namespace App\Service\AI\Guest;

use App\Models\AI\AiUsageEvent;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\Forms\ActivationReportWindow;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * What all guests together may spend in a day.
 *
 * Two ceilings, because each fails differently. The count of conversions is
 * claimed atomically on acceptance, so a burst cannot overshoot it; it lives
 * in the cache and a cache flush resets it. The dollar budget reads what guest
 * calls actually cost from the usage log, which is durable, and holds a
 * reservation for each conversion still running, whose cost is not known yet.
 *
 * Days are Israel days (`formy.guest_ai.timezone`), so the budget resets at
 * midnight for the people using it.
 */
final class GuestAiBudget
{
    private const VERDICT_SECONDS = 60;

    public function day(): string
    {
        return CarbonImmutable::now($this->timezone())->toDateString();
    }

    /** The start of the current day, as an instant. */
    public function dayStart(): CarbonImmutable
    {
        return CarbonImmutable::now($this->timezone())->startOfDay()->utc();
    }

    /**
     * Take one of today's conversions, or refuse: true when it was taken.
     */
    public function claimConversion(): bool
    {
        $cap = (int) config('formy.guest_ai.daily_conversions', 0);

        if ($cap <= 0) {
            return false;
        }

        $key = $this->conversionsKey($this->day());
        Cache::add($key, 0, now()->addDays(2));

        if ((int) Cache::increment($key) > $cap) {
            Cache::decrement($key);

            return false;
        }

        return true;
    }

    /** Give back a conversion that was claimed and never ran. */
    public function releaseConversion(string $day): void
    {
        $key = $this->conversionsKey($day);

        if ((int) Cache::get($key, 0) > 0) {
            Cache::decrement($key);
        }
    }

    public function conversionsToday(): int
    {
        return (int) Cache::get($this->conversionsKey($this->day()), 0);
    }

    /** What guest calls have cost today, in USD millionths. */
    public function spentTodayMicros(): int
    {
        return (int) AiUsageEvent::query()
            ->where('is_guest', true)
            ->where('created_at', '>=', ActivationReportWindow::databaseTime($this->dayStart()))
            ->sum('cost_micros');
    }

    /** Held for the conversions still waiting or running. */
    public function reservedMicros(): int
    {
        return $this->pending() * $this->reserveMicros();
    }

    public function pending(): int
    {
        return AiFormCompletion::query()
            ->where('guest', true)
            ->whereIn('status', [AiFormCompletion::STATUS_PENDING, AiFormCompletion::STATUS_PROCESSING])
            ->count();
    }

    /** Whether one more conversion fits in today's dollar budget. */
    public function hasRoomForOne(): bool
    {
        return $this->spentTodayMicros() + $this->reservedMicros() + $this->reserveMicros() <= $this->budgetMicros();
    }

    /**
     * Whether today is spent, by count or by money. Cached for a minute: the
     * feature flags and every upload ask, and the answer moves slowly.
     */
    public function exhausted(): bool
    {
        $cached = Cache::remember(
            'guest-ai:budget-verdict:' . $this->day(),
            self::VERDICT_SECONDS,
            fn () => ['exhausted' => $this->exhaustedNow()],
        );

        return (bool) ($cached['exhausted'] ?? false);
    }

    public function exhaustedNow(): bool
    {
        return $this->conversionsToday() >= (int) config('formy.guest_ai.daily_conversions', 0)
            || ! $this->hasRoomForOne();
    }

    public function forgetVerdict(): void
    {
        Cache::forget('guest-ai:budget-verdict:' . $this->day());
    }

    /**
     * Say once a day that the budget ran out. Critical, so it reaches Sentry:
     * a converter that stopped converting looks, from the outside, like a
     * quiet day.
     */
    public function alertOnce(): void
    {
        if (! Cache::add('guest-ai:budget-alerted:' . $this->day(), true, now()->addDay())) {
            return;
        }

        Log::critical('GuestAiBudgetExhausted', $this->snapshot());
    }

    /**
     * @return array<string, int|float|string>
     */
    public function snapshot(): array
    {
        return [
            'day' => $this->day(),
            'conversions' => $this->conversionsToday(),
            'conversion_cap' => (int) config('formy.guest_ai.daily_conversions', 0),
            'pending' => $this->pending(),
            'spent_usd' => round($this->spentTodayMicros() / 1_000_000, 6),
            'reserved_usd' => round($this->reservedMicros() / 1_000_000, 6),
            'budget_usd' => round($this->budgetMicros() / 1_000_000, 6),
        ];
    }

    private function budgetMicros(): int
    {
        return (int) round((float) config('formy.guest_ai.daily_budget_usd', 0) * 1_000_000);
    }

    private function reserveMicros(): int
    {
        return (int) round((float) config('formy.guest_ai.reserve_usd', 0) * 1_000_000);
    }

    private function conversionsKey(string $day): string
    {
        return 'guest-ai:conversions:' . $day;
    }

    private function timezone(): string
    {
        return (string) config('formy.guest_ai.timezone', 'Asia/Jerusalem');
    }
}
