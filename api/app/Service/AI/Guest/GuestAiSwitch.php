<?php

namespace App\Service\AI\Guest;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The off switch for the no-signup converter.
 *
 * `FORMY_GUEST_AI_ENABLED` turns the converter off too, but only with a
 * deploy. This turns it off in seconds and stays off until someone turns it
 * back on: abuse, a cost spike or a bad week at the provider are reasons to
 * stop now and look later. The record of who paused it and why is the
 * setting itself; the admin endpoint also writes the audit log.
 */
final class GuestAiSwitch
{
    private const CACHE_KEY = 'guest-ai:pause';

    private const CACHE_SECONDS = 30;

    /**
     * The pause record, or null while the converter runs.
     *
     * @return array{reason: string, paused_at: string, paused_by: ?int}|null
     */
    public function state(): ?array
    {
        // Wrapped, because the healthy state is null and `remember` treats a
        // cached null as a miss.
        $cached = Cache::remember(self::CACHE_KEY, self::CACHE_SECONDS, fn () => ['state' => $this->read()]);

        return is_array($cached) && is_array($cached['state'] ?? null) ? $cached['state'] : null;
    }

    public function isPaused(): bool
    {
        return $this->state() !== null;
    }

    /**
     * @return array{reason: string, paused_at: string, paused_by: ?int}
     */
    public function pause(string $reason, ?User $by = null): array
    {
        $reason = mb_substr(trim($reason), 0, 200);
        $state = [
            'reason' => $reason !== '' ? $reason : 'manual',
            'paused_at' => now()->toIso8601String(),
            'paused_by' => $by?->id,
        ];

        Setting::set(SettingsKey::GUEST_AI_PAUSE, $state);
        Cache::forget(self::CACHE_KEY);

        Log::warning('Guest AI conversions paused', ['reason' => $state['reason'], 'paused_by' => $by?->id]);

        return $state;
    }

    public function resume(?User $by = null): void
    {
        Setting::forget(SettingsKey::GUEST_AI_PAUSE);
        Cache::forget(self::CACHE_KEY);

        Log::warning('Guest AI conversions resumed', ['resumed_by' => $by?->id]);
    }

    private function read(): ?array
    {
        try {
            $value = Setting::get(SettingsKey::GUEST_AI_PAUSE);
        } catch (Throwable) {
            return null;
        }

        return is_array($value) ? $value : null;
    }
}
