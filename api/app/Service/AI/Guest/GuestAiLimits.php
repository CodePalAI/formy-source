<?php

namespace App\Service\AI\Guest;

use Illuminate\Support\Facades\Cache;

/**
 * How many conversions one guest may run in a day.
 *
 * Per device - a random id the browser keeps - and per IP address. The device
 * limit is about fairness: a script can omit or rotate the id, and is then
 * held by the IP limit, the CAPTCHA and the global budget. The IP limit is
 * deliberately roomier, because Israeli mobile carriers put many subscribers
 * behind one address.
 *
 * Claimed when a conversion is accepted, and given back if it fails, so a
 * guest who hit our error has not spent their day on it. The burst limit -
 * attempts, accepted or not - is the route's throttle, not this.
 */
final class GuestAiLimits
{
    public const DEVICE_LIMIT = 'device_limit';

    public const IP_LIMIT = 'ip_limit';

    public function __construct(private GuestAiBudget $budget)
    {
    }

    /**
     * Which limit is already full, without taking anything.
     */
    public function refusal(?string $deviceKey, string $ipKey): ?string
    {
        $day = $this->budget->day();

        if ($deviceKey !== null && $this->count('device', $deviceKey, $day) >= $this->perDevice()) {
            return self::DEVICE_LIMIT;
        }

        return $this->count('ip', $ipKey, $day) >= $this->perIp() ? self::IP_LIMIT : null;
    }

    /**
     * Take one conversion from each limit, or neither: null when taken, else
     * which limit refused. Claimed before it is checked, so two uploads at once
     * cannot both slip under a limit.
     */
    public function claim(?string $deviceKey, string $ipKey, string $day): ?string
    {
        if ($deviceKey !== null && $this->increment('device', $deviceKey, $day) > $this->perDevice()) {
            $this->decrement('device', $deviceKey, $day);

            return self::DEVICE_LIMIT;
        }

        if ($this->increment('ip', $ipKey, $day) > $this->perIp()) {
            $this->decrement('ip', $ipKey, $day);

            if ($deviceKey !== null) {
                $this->decrement('device', $deviceKey, $day);
            }

            return self::IP_LIMIT;
        }

        return null;
    }

    /** Give back a conversion that failed, on the day it was taken from. */
    public function refund(?string $deviceKey, string $ipKey, string $day): void
    {
        if ($deviceKey !== null) {
            $this->decrement('device', $deviceKey, $day);
        }

        $this->decrement('ip', $ipKey, $day);
    }

    public function perDevice(): int
    {
        return max(1, (int) config('formy.guest_ai.per_device_daily', 2));
    }

    public function perIp(): int
    {
        return max(1, (int) config('formy.guest_ai.per_ip_daily', 10));
    }

    private function count(string $kind, string $key, string $day): int
    {
        return (int) Cache::get($this->key($kind, $key, $day), 0);
    }

    private function increment(string $kind, string $key, string $day): int
    {
        $cacheKey = $this->key($kind, $key, $day);
        Cache::add($cacheKey, 0, now()->addDays(2));

        return (int) Cache::increment($cacheKey);
    }

    private function decrement(string $kind, string $key, string $day): void
    {
        $cacheKey = $this->key($kind, $key, $day);

        if ((int) Cache::get($cacheKey, 0) > 0) {
            Cache::decrement($cacheKey);
        }
    }

    private function key(string $kind, string $key, string $day): string
    {
        return "guest-ai:daily:{$day}:{$kind}:{$key}";
    }
}
