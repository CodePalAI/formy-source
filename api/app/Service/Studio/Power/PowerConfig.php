<?php

namespace App\Service\Studio\Power;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * The numbers the switch works with, read once from config/studio_power.php.
 */
final class PowerConfig
{
    /**
     * @param  list<int>  $days  Carbon dayOfWeek, 0 = Sunday
     */
    public function __construct(
        public readonly int $fixedEngines,
        public readonly int $fixedWorkers,
        public readonly int $maxEngines,
        public readonly int $maxWorkers,
        public readonly int $enginePool,
        public readonly int $jobsPerWorker,
        public readonly string $timezone,
        public readonly array $days,
        public readonly string $open,
        public readonly string $close,
        public readonly int $coolDownMinutes,
        public readonly int $sleepAfterMinutes,
    ) {
    }

    /** @param  array<string, mixed>|null  $config  config('studio_power') when null */
    public static function fromConfig(?array $config = null): self
    {
        $config ??= (array) config('studio_power', []);
        $hours = (array) ($config['business_hours'] ?? []);
        $engineCpu = (int) ($config['sizes']['engine_cpu'] ?? 2048);

        return new self(
            fixedEngines: max(0, (int) ($config['fixed']['engines'] ?? 1)),
            fixedWorkers: max(0, (int) ($config['fixed']['workers'] ?? 1)),
            maxEngines: max(1, (int) ($config['max']['engines'] ?? 4)),
            maxWorkers: max(1, (int) ($config['max']['workers'] ?? 8)),
            // The engine's own DOCS_ENGINE_WORKERS: max(1, floor(cpu / 1024)).
            enginePool: max(1, intdiv($engineCpu, 1024)),
            jobsPerWorker: max(1, (int) ($config['jobs_per_worker'] ?? 25)),
            timezone: (string) ($hours['timezone'] ?? 'Asia/Jerusalem'),
            days: array_values(array_map('intval', (array) ($hours['days'] ?? [0, 1, 2, 3, 4]))),
            open: self::clock((string) ($hours['open'] ?? ''), '07:15'),
            close: self::clock((string) ($hours['close'] ?? ''), '19:45'),
            coolDownMinutes: max(1, (int) ($config['cool_down_minutes'] ?? 10)),
            sleepAfterMinutes: max(1, (int) ($config['sleep_after_minutes'] ?? 30)),
        );
    }

    /** Whether `$at` falls inside business hours, in their own time zone. */
    public function inBusinessHours(CarbonInterface $at): bool
    {
        $local = CarbonImmutable::instance($at)->setTimezone($this->timezone);
        if (! in_array($local->dayOfWeek, $this->days, true)) {
            return false;
        }

        $time = $local->format('H:i');

        return $time >= $this->open && $time < $this->close;
    }

    private static function clock(string $value, string $default): string
    {
        return preg_match('/\A(?:[01]\d|2[0-3]):[0-5]\d\z/', $value) === 1 ? $value : $default;
    }
}
