<?php

namespace App\Services\Messaging\Welcome;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The operator's switches for the WhatsApp welcome, edited on the admin
 * screen and stored as one settings row.
 *
 * Read through a short cache because `GET /content/feature-flags` asks on
 * every page view once the channel is ready, and that endpoint is otherwise
 * served without touching the database. A read that fails answers with the
 * defaults, whose mode is `off`, and says so through unreadable(): a blip
 * can delay a welcome, but it must neither send one nobody switched on nor
 * be mistaken for an operator switching it off.
 */
final class WelcomeSettings
{
    public const MODE_OFF = 'off';

    public const MODE_LIVE = 'live';

    public const MODES = [self::MODE_OFF, self::MODE_LIVE];

    private const CACHE_KEY = 'formy:whatsapp_welcome:settings:v1';

    private const CACHE_SECONDS = 60;

    public const DEFAULTS = [
        'mode' => self::MODE_OFF,
        // Send the same tutorial once by SMS when the number is not on
        // WhatsApp, for an account that gave it under the welcome_v2 notice.
        // Every SMS is paid for, so it starts off.
        'sms_fallback' => false,
        // Long enough to read the confirmation screen, short enough that the
        // video arrives while the person is still setting up.
        'delay_seconds' => 60,
        'hourly_cap' => 60,
        'daily_cap' => 300,
        'dedupe_days' => 30,
        // ISO 3166 regions a welcome may go to. Empty means every region.
        'allowed_countries' => [],
        // Applies only to a send that is already late; see WelcomeQuietHours.
        'quiet_hours' => [
            'enabled' => true,
            'timezone' => 'Asia/Jerusalem',
            'night_start' => '21:00',
            'night_end' => '08:00',
            'shabbat' => true,
            // Friday evening to Saturday night.
            'shabbat_start' => '16:00',
            'shabbat_end' => '20:00',
        ],
    ];

    /** @var array<string, array{0: int, 1: int}> */
    public const LIMITS = [
        'delay_seconds' => [0, 86400],
        'hourly_cap' => [1, 500],
        'daily_cap' => [1, 5000],
        'dedupe_days' => [0, 365],
    ];

    private ?array $resolved = null;

    private bool $unreadable = false;

    /** @return array<string, mixed> */
    public function all(): array
    {
        if ($this->resolved !== null) {
            return $this->resolved;
        }

        $values = self::normalize($this->stored());

        // A failed read is not remembered: the next question tries again.
        return $this->unreadable ? $values : $this->resolved = $values;
    }

    /** Whether the last read failed, so all() answered with the defaults rather than the stored settings. */
    public function unreadable(): bool
    {
        return $this->unreadable;
    }

    public function mode(): string
    {
        return $this->all()['mode'];
    }

    public function live(): bool
    {
        return $this->mode() === self::MODE_LIVE;
    }

    /** Whether the operator switched the SMS fallback on; says nothing about the mode or Micropay. */
    public function smsFallback(): bool
    {
        return $this->all()['sms_fallback'] === true;
    }

    /**
     * Store the operator's values, normalised. Returns what was stored, which
     * can differ from what was sent: unknown keys are dropped and numbers are
     * clamped, so the admin screen shows what the system heard.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function update(array $input): array
    {
        $current = $this->all();
        if ($this->unreadable) {
            // Writing now would store the defaults over every setting the
            // operator did not touch.
            throw new \RuntimeException('The WhatsApp welcome settings could not be read, so nothing was changed.');
        }
        $next = $current;

        foreach (array_keys(self::DEFAULTS) as $key) {
            if (! array_key_exists($key, $input)) {
                continue;
            }

            $next[$key] = $key === 'quiet_hours' && is_array($input[$key])
                ? array_merge($current['quiet_hours'], $input[$key])
                : $input[$key];
        }

        $next = self::normalize($next);
        Setting::set(SettingsKey::WHATSAPP_WELCOME, $next);
        $this->flush();

        return $next;
    }

    public function flush(): void
    {
        $this->resolved = null;
        Cache::forget(self::CACHE_KEY);
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    public static function normalize(array $values): array
    {
        $out = self::DEFAULTS;

        if (in_array($values['mode'] ?? null, self::MODES, true)) {
            $out['mode'] = $values['mode'];
        }

        if (array_key_exists('sms_fallback', $values)) {
            $out['sms_fallback'] = filter_var($values['sms_fallback'], FILTER_VALIDATE_BOOL);
        }

        foreach (self::LIMITS as $key => [$min, $max]) {
            if (isset($values[$key]) && is_numeric($values[$key])) {
                $out[$key] = max($min, min($max, (int) $values[$key]));
            }
        }

        if (is_array($values['allowed_countries'] ?? null)) {
            $countries = [];
            foreach ($values['allowed_countries'] as $country) {
                if (is_string($country) && preg_match('/\A[A-Za-z]{2}\z/', trim($country)) === 1) {
                    $countries[] = strtoupper(trim($country));
                }
            }
            $out['allowed_countries'] = array_values(array_unique($countries));
        }

        $quiet = is_array($values['quiet_hours'] ?? null) ? $values['quiet_hours'] : [];
        foreach (['enabled', 'shabbat'] as $flag) {
            if (array_key_exists($flag, $quiet)) {
                $out['quiet_hours'][$flag] = filter_var($quiet[$flag], FILTER_VALIDATE_BOOL);
            }
        }
        foreach (['night_start', 'night_end', 'shabbat_start', 'shabbat_end'] as $time) {
            if (is_string($quiet[$time] ?? null) && preg_match('/\A(?:[01]\d|2[0-3]):[0-5]\d\z/', $quiet[$time]) === 1) {
                $out['quiet_hours'][$time] = $quiet[$time];
            }
        }
        if (is_string($quiet['timezone'] ?? null) && in_array($quiet['timezone'], timezone_identifiers_list(), true)) {
            $out['quiet_hours']['timezone'] = $quiet['timezone'];
        }

        return $out;
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        $this->unreadable = false;

        try {
            $value = Cache::remember(self::CACHE_KEY, self::CACHE_SECONDS, function (): array {
                $stored = Setting::get(SettingsKey::WHATSAPP_WELCOME);

                return is_array($stored) ? $stored : [];
            });
        } catch (Throwable $exception) {
            Log::warning('messaging.welcome.settings_unreadable', ['exception' => $exception::class]);
            $this->unreadable = true;

            return [];
        }

        return is_array($value) ? $value : [];
    }
}
