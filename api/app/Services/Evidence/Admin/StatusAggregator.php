<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

use App\Models\AdminSecurityKey;
use App\Models\Evidence\EvidenceCaptureLease;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Evidence\EvidenceStatusNotice;
use App\Models\UserFeatureFlag;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use Illuminate\Http\Request;
use Throwable;

final class StatusAggregator
{
    public function __construct(private EvidencePlane $plane, private ReadinessChecks $readiness, private OperatorAccess $access)
    {
    }

    public function build(Request $request): array
    {
        $role = (string) $request->attributes->get('evidence_role', 'unknown');
        $user = $request->user();
        [$plane, $planeError] = $this->planeStatus();
        $lease = EvidenceCaptureLease::query()->latest('expires_at')->first();
        $statusCounts = EvidenceRequest::query()->selectRaw('status, count(*) as aggregate')->groupBy('status')->pluck('aggregate', 'status')->all();
        $backlog = [];
        foreach ([EvidenceRequest::STATUS_APPROVAL_RECORDED, EvidenceRequest::STATUS_PROCESSING, EvidenceRequest::STATUS_VALIDATING, EvidenceRequest::STATUS_PRESERVING, EvidenceRequest::STATUS_FINALIZING, EvidenceRequest::STATUS_OUTCOME_UNKNOWN] as $state) {
            $backlog[$state] = (int) ($statusCounts[$state] ?? 0);
        }

        $pilotIds = array_values(array_map('strval', (array) config('evidence.pilot_workspace_ids', [])));
        if ($role === 'emergency') {
            $pilotIds = [];
            $plane['keys'] = [];
        }

        return [
            'enabled' => (bool) config('evidence.enabled'),
            'environment' => (string) config('evidence.environment'),
            'driver' => (string) config('evidence.plane_driver'),
            'allowlist_version' => (string) config('evidence.allowlist.version'),
            'plane' => array_merge($plane, ['error' => $planeError]),
            'lease' => $lease ? ['id' => $lease->id, 'expires_at' => optional($lease->expires_at)->toJSON(), 'fresh' => $lease->expires_at?->isFuture() ?? false] : null,
            'backlog' => $backlog,
            'attention_required' => (int) ($statusCounts[EvidenceRequest::STATUS_ATTENTION_REQUIRED] ?? 0),
            'completed_24h' => EvidenceRequest::query()->where('status', EvidenceRequest::STATUS_COMPLETED)->where('completed_at', '>=', now()->subDay())->count(),
            'oldest_pending_at' => optional(EvidenceRequest::query()->whereIn('status', EvidenceRequest::PROCESSING_STATUSES)->oldest('created_at')->value('created_at'))?->toJSON(),
            'pilot' => ['workspace_ids' => $pilotIds, 'grants' => $this->protectedSigningGrants()],
            'notice' => $this->notice(),
            'readiness' => $this->readiness->run($user),
            'viewer' => [
                'role' => $role,
                'has_security_key' => $user ? AdminSecurityKey::query()->where('user_id', $user->id)->whereNull('revoked_at')->exists() : false,
                'can' => $this->access->capabilityMap($role),
            ],
        ];
    }

    private function planeStatus(): array
    {
        try {
            $status = $this->plane->status();

            return [[
                'reachable' => true,
                'state' => $status['state'] ?? null,
                'epoch' => $status['epoch'] ?? null,
                'changed_at' => $status['changed_at'] ?? null,
                'reason_code' => $status['reason_code'] ?? null,
                'keys' => $status['keys'] ?? [],
                'inventory' => $status['inventory'] ?? ['last_root_date' => null, 'last_root_digest' => null],
                'checks' => $status['checks'] ?? [],
                'time' => $status['time'] ?? null,
            ], null];
        } catch (Throwable $exception) {
            return [[
                'reachable' => false,
                'state' => 'unavailable',
                'epoch' => null,
                'changed_at' => null,
                'reason_code' => null,
                'keys' => [],
                'inventory' => ['last_root_date' => null, 'last_root_digest' => null],
                'checks' => [],
                'time' => now()->toJSON(),
            ], $exception instanceof PlaneException ? $exception->code : 'unreachable'];
        }
    }

    private function notice(): ?array
    {
        $notice = EvidenceStatusNotice::query()->whereNull('cleared_at')->latest('posted_at')->first();
        if (! $notice) {
            return null;
        }

        return ['id' => $notice->id, 'level' => $notice->level, 'message_he' => $notice->message_he, 'message_en' => $notice->message_en, 'posted_by' => $notice->posted_by, 'posted_at' => optional($notice->posted_at)->toJSON(), 'cleared_at' => null];
    }

    private function protectedSigningGrants(): int
    {
        try {
            return UserFeatureFlag::query()->enabled()->where('flag', 'protected_signing')->distinct('user_id')->count('user_id');
        } catch (Throwable) {
            return 0;
        }
    }
}
