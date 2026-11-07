<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use App\Models\Evidence\EvidenceCaptureLease;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneLease;
use Carbon\CarbonImmutable;
use Throwable;

final class CaptureLeaseProvider
{
    public function __construct(private readonly EvidencePlane $plane)
    {
    }

    public function acquire(): PlaneLease
    {
        $min = (int) config('evidence.lease.min_remaining_seconds', 5);
        $threshold = CarbonImmutable::now('UTC')->addSeconds($min);
        $row = EvidenceCaptureLease::query()
            ->where('state', 'running')
            ->where('expires_at', '>', $threshold)
            ->orderByDesc('expires_at')
            ->first();

        if ($row) {
            return new PlaneLease($row->id, (int) $row->epoch, (string) $row->state, CarbonImmutable::parse($row->issued_at)->utc(), CarbonImmutable::parse($row->expires_at)->utc());
        }

        try {
            $lease = $this->plane->lease();
            if ($lease->state !== 'running' || $lease->remainingSeconds() < $min) {
                throw new EvidenceUnavailable();
            }
            EvidenceCaptureLease::query()->updateOrCreate(['id' => $lease->id], [
                'epoch' => $lease->epoch,
                'state' => $lease->state,
                'issued_at' => $lease->issuedAt,
                'expires_at' => $lease->expiresAt,
            ]);

            return $lease;
        } catch (EvidenceUnavailable $e) {
            throw $e;
        } catch (Throwable $e) {
            throw new EvidenceUnavailable(message: 'evidence_unavailable', retryAfter: 30, previous: $e);
        }
    }
}
