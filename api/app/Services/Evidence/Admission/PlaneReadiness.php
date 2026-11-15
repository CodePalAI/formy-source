<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

use App\Services\Evidence\Plane\EvidencePlane;
use Illuminate\Support\Facades\Cache;
use Throwable;

final class PlaneReadiness
{
    private const CACHE_KEY = 'evidence.plane_readiness.v1';

    public function __construct(private readonly EvidencePlane $plane)
    {
    }

    /** @return array{state: 'running'|'paused'|'unavailable', checked_at: string, epoch: ?int} */
    public function current(): array
    {
        return Cache::remember(self::CACHE_KEY, 30, function (): array {
            $checkedAt = now()->utc()->toJSON();
            if (! (bool) config('evidence.enabled', false)) {
                return ['state' => 'unavailable', 'checked_at' => $checkedAt, 'epoch' => null];
            }

            try {
                $status = $this->plane->status();
                $state = ($status['state'] ?? null) === 'running' ? 'running' : (($status['state'] ?? null) === 'paused' ? 'paused' : 'unavailable');

                return [
                    'state' => $state,
                    'checked_at' => $checkedAt,
                    'epoch' => isset($status['epoch']) ? (int) $status['epoch'] : null,
                ];
            } catch (Throwable) {
                return ['state' => 'unavailable', 'checked_at' => $checkedAt, 'epoch' => null];
            }
        });
    }

    public function forget(): void
    {
        Cache::forget(self::CACHE_KEY);
    }
}
