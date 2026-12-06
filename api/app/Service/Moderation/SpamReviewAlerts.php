<?php

namespace App\Service\Moderation;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The operator's switch for "Review needed" spam alerts.
 *
 * Spam detection answers in one of three ways: abuse, needs review, or fine.
 * Abuse always becomes a critical alert. "Needs review" was mostly false
 * positives on legitimate Hebrew contracts, so it only becomes an alert (and
 * an operator email) while an admin has switched this on. Detection itself is
 * unchanged either way.
 *
 * Off by default and off when nothing is stored. Read through a short cache
 * because every saved form asks; a read that fails answers off, which only
 * ever holds back a warning, never an abuse alert.
 */
final class SpamReviewAlerts
{
    private const CACHE_KEY = 'formy:spam_review_alerts:v1';

    private const CACHE_SECONDS = 60;

    public function enabled(): bool
    {
        return $this->record()['enabled'];
    }

    /**
     * @return array{enabled: bool, set_by_id: int|null, set_by_name: string|null, set_at: string|null}
     */
    public function record(): array
    {
        try {
            $stored = Cache::remember(self::CACHE_KEY, self::CACHE_SECONDS, function (): array {
                $value = Setting::get(SettingsKey::SPAM_REVIEW_ALERTS);

                return is_array($value) ? $value : [];
            });
        } catch (Throwable $exception) {
            Log::warning('moderation.spam_review_alerts.unreadable', ['exception' => $exception::class]);
            $stored = [];
        }

        return self::normalize(is_array($stored) ? $stored : []);
    }

    /**
     * @return array{enabled: bool, set_by_id: int|null, set_by_name: string|null, set_at: string|null}
     */
    public function update(bool $enabled, ?User $by = null): array
    {
        $record = self::normalize([
            'enabled' => $enabled,
            'set_by_id' => $by?->id,
            'set_by_name' => $by?->name,
            'set_at' => now()->toIso8601String(),
        ]);

        Setting::set(SettingsKey::SPAM_REVIEW_ALERTS, $record);
        $this->flush();

        return $record;
    }

    public function flush(): void
    {
        Cache::forget(self::CACHE_KEY);
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array{enabled: bool, set_by_id: int|null, set_by_name: string|null, set_at: string|null}
     */
    private static function normalize(array $values): array
    {
        return [
            // Only a stored `true` counts: anything else is off.
            'enabled' => ($values['enabled'] ?? false) === true,
            'set_by_id' => is_int($values['set_by_id'] ?? null) ? $values['set_by_id'] : null,
            'set_by_name' => is_string($values['set_by_name'] ?? null) ? $values['set_by_name'] : null,
            'set_at' => is_string($values['set_at'] ?? null) ? $values['set_at'] : null,
        ];
    }
}
