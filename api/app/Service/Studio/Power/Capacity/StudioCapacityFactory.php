<?php

namespace App\Service\Studio\Power\Capacity;

/**
 * The capacity Studio runs on, or null when nothing is configured to manage
 * it (local, CI, self-hosted, or a deploy that did not pass its fixed
 * counts): then every mode behaves as `fixed` and no AWS call is made.
 *
 * `$profile` picks the AWS limits (config studio_power.aws): `wake` runs
 * inside a request, a dispatch or a job; `controller` in the scheduler.
 */
class StudioCapacityFactory
{
    public function configured(): bool
    {
        if (app()->bound(StudioCapacity::class)) {
            return true;
        }

        $config = (array) config('studio_power', []);

        return trim((string) ($config['cluster'] ?? '')) !== ''
            && trim((string) ($config['engine_service'] ?? '')) !== ''
            && trim((string) ($config['worker_service'] ?? '')) !== ''
            && is_numeric($config['fixed']['engines'] ?? null)
            && is_numeric($config['fixed']['workers'] ?? null);
    }

    public function make(string $profile = 'wake'): ?StudioCapacity
    {
        if (app()->bound(StudioCapacity::class)) {
            return app(StudioCapacity::class);
        }

        if (! $this->configured()) {
            return null;
        }

        $config = (array) config('studio_power', []);

        return new EcsStudioCapacity(
            (string) $config['cluster'],
            (string) $config['engine_service'],
            (string) $config['worker_service'],
            (string) ($config['region'] ?? 'us-east-1'),
            (array) ($config['aws'][$profile] ?? $config['aws']['wake'] ?? []),
        );
    }
}
