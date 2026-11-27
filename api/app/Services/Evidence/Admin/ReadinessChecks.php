<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

use App\Models\AdminSecurityKey;
use App\Models\Evidence\EvidenceRequest;
use App\Models\User;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Roots\RootMirror;
use App\Services\Evidence\Trust\PinnedTrust;
use App\Services\Evidence\Plane\PlaneException;
use Throwable;

final class ReadinessChecks
{
    public function __construct(private EvidencePlane $plane, private PinnedTrust $trust, private RootMirror $roots)
    {
    }

    /** @return array{ok: bool, checks: list<array{key: string, ok: bool, detail: ?string}>} */
    public function run(?User $viewer = null, bool $forResume = false): array
    {
        $status = null;
        $planeError = null;
        try {
            $status = $this->plane->status();
        } catch (Throwable $exception) {
            $planeError = $exception instanceof PlaneException ? $exception->code : 'unreachable';
        }

        $checks = [
            $this->check('service_enabled', (bool) config('evidence.enabled'), 'disabled'),
            $this->check('production_driver', app()->environment('production') ? config('evidence.plane_driver') === 'http' : true, 'driver_not_http'),
            $this->check('binding_secret', filled(config('evidence.binding.secret')), 'missing_secret'),
            $this->check('plane_reachable', $status !== null, $planeError ?? 'unreachable'),
            $this->check('plane_running', $forResume ? true : (($status['state'] ?? null) === 'running'), 'not_running'),
            $this->check('keys_active', $this->hasActiveKey($status), 'no_active_key'),
            $this->check('trust_pinned', $this->trustPinned(), 'drift'),
            $this->check('root_current', $this->rootCurrent($status), 'missing_root'),
            $this->check('no_stale_attention', ! EvidenceRequest::query()->where('status', EvidenceRequest::STATUS_ATTENTION_REQUIRED)->where('updated_at', '<', now()->subDay())->exists(), 'stale_attention'),
            $this->check('alert_channel', count((array) config('evidence.alert_emails', [])) > 0, 'missing_alerts'),
            $this->check('security_key', $viewer ? AdminSecurityKey::query()->where('user_id', $viewer->id)->whereNull('revoked_at')->exists() : false, 'missing_key'),
        ];

        return ['ok' => collect($checks)->every(fn (array $check): bool => $check['ok']), 'checks' => $checks];
    }

    private function check(string $key, bool $ok, ?string $detail): array
    {
        return ['key' => $key, 'ok' => $ok, 'detail' => $ok ? null : $detail];
    }

    private function hasActiveKey(?array $status): bool
    {
        foreach ((array) ($status['keys'] ?? []) as $key) {
            if (($key['status'] ?? null) === 'active') {
                return true;
            }
        }

        return false;
    }

    private function trustPinned(): bool
    {
        try {
            $drift = $this->trust->drift();

            return (bool) ($drift['ok'] ?? false);
        } catch (Throwable) {
            return false;
        }
    }

    private function rootCurrent(?array $status): bool
    {
        try {
            $latest = $this->roots->latest();
            if (is_array($latest) && isset($latest['date'])) {
                return (string) $latest['date'] >= now()->subDay()->toDateString();
            }
        } catch (Throwable) {
            return false;
        }

        $date = $status['inventory']['last_root_date'] ?? null;
        if (! is_string($date) || $date === '') {
            return false;
        }

        return $date >= now()->subDay()->toDateString();
    }
}
