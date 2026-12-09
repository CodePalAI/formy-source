<?php

namespace App\Service\Studio\Power;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * Where the Studio power switch stands: one settings row,
 * `{mode, set_by_id, set_by_name, set_at, note}`, absent meaning `fixed`.
 *
 * Read through a short shared cache, because every Studio request, engine
 * call and queued Studio job asks. A read that fails answers `fixed` and says
 * so through unreadable(): capacity then stays as the deploy set it (no wake,
 * no sleep), and nobody is told Studio is paused because of a blip.
 */
final class StudioPowerSettings
{
    private const CACHE_KEY = 'formy:studio_power:settings:v1';

    private const CACHE_SECONDS = 60;

    /** Long-lived workers ask again after this many seconds. */
    private const MEMO_SECONDS = 5.0;

    /** @var array<string, mixed>|null */
    private ?array $resolved = null;

    private float $resolvedAt = 0.0;

    private bool $unreadable = false;

    /**
     * @return array{mode: string, set_by_id: int|null, set_by_name: string|null, set_at: string|null, note: string|null}
     */
    public function record(): array
    {
        if ($this->resolved !== null && microtime(true) - $this->resolvedAt < self::MEMO_SECONDS) {
            return $this->resolved;
        }

        $record = self::normalize($this->stored());
        if ($this->unreadable) {
            return $record;
        }

        $this->resolvedAt = microtime(true);

        return $this->resolved = $record;
    }

    public function mode(): StudioPowerMode
    {
        return StudioPowerMode::from($this->record()['mode']);
    }

    /** Whether the last read failed, so record() answered `fixed` rather than what is stored. */
    public function unreadable(): bool
    {
        return $this->unreadable;
    }

    /**
     * @return array{mode: string, set_by_id: int|null, set_by_name: string|null, set_at: string|null, note: string|null}
     */
    public function update(StudioPowerMode $mode, ?User $by, ?string $note): array
    {
        $this->forget();
        $this->record();
        if ($this->unreadable) {
            throw new RuntimeException('The Studio power setting could not be read, so nothing was changed.');
        }

        $note = $note === null ? null : trim($note);
        $record = [
            'mode' => $mode->value,
            'set_by_id' => $by?->id,
            'set_by_name' => $by?->name,
            'set_at' => now()->toIso8601String(),
            'note' => $note === null || $note === '' ? null : mb_substr($note, 0, 500),
        ];

        Setting::set(SettingsKey::STUDIO_POWER, $record);
        $this->flush();

        return self::normalize($record);
    }

    /**
     * Read the table itself, not the shared copy, and refresh that copy: the
     * controller does, once a minute, so a change made anywhere is acted on
     * within a minute even if the cache missed it.
     *
     * @return array{mode: string, set_by_id: int|null, set_by_name: string|null, set_at: string|null, note: string|null}
     */
    public function fresh(): array
    {
        $this->forget();
        $this->unreadable = false;

        try {
            $stored = Setting::get(SettingsKey::STUDIO_POWER);
        } catch (Throwable $exception) {
            Log::warning('studio.power.settings_unreadable', ['exception' => $exception::class]);
            $this->unreadable = true;

            return self::normalize([]);
        }

        $value = is_array($stored) ? $stored : [];
        try {
            Cache::put(self::CACHE_KEY, $value, self::CACHE_SECONDS);
        } catch (Throwable) {
            // Others read the table themselves until the cache answers again.
        }

        $this->resolvedAt = microtime(true);

        return $this->resolved = self::normalize($value);
    }

    /** Drop the shared cache and this instance's copy, so the next read sees the table. */
    public function flush(): void
    {
        $this->forget();
        try {
            Cache::forget(self::CACHE_KEY);
        } catch (Throwable) {
            // The next read falls back to `fixed` until the cache answers again.
        }
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array{mode: string, set_by_id: int|null, set_by_name: string|null, set_at: string|null, note: string|null}
     */
    public static function normalize(array $values): array
    {
        $mode = StudioPowerMode::tryFrom((string) ($values['mode'] ?? ''));

        return [
            'mode' => ($mode ?? StudioPowerMode::Fixed)->value,
            'set_by_id' => is_numeric($values['set_by_id'] ?? null) ? (int) $values['set_by_id'] : null,
            'set_by_name' => is_string($values['set_by_name'] ?? null) ? $values['set_by_name'] : null,
            'set_at' => is_string($values['set_at'] ?? null) ? $values['set_at'] : null,
            'note' => is_string($values['note'] ?? null) ? $values['note'] : null,
        ];
    }

    private function forget(): void
    {
        $this->resolved = null;
        $this->resolvedAt = 0.0;
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        $this->unreadable = false;

        try {
            $value = Cache::remember(self::CACHE_KEY, self::CACHE_SECONDS, function (): array {
                $stored = Setting::get(SettingsKey::STUDIO_POWER);

                return is_array($stored) ? $stored : [];
            });
        } catch (Throwable $exception) {
            Log::warning('studio.power.settings_unreadable', ['exception' => $exception::class]);
            $this->unreadable = true;

            return [];
        }

        return is_array($value) ? $value : [];
    }
}
