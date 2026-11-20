<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

final class OperatorAccess
{
    /** @var array<int, string> */
    public const ABILITIES = [
        'status',
        'requests',
        'retry',
        'pause',
        'resume',
        'changes',
        'changes.store',
        'changes.approve',
        'changes.execute',
        'changes.cancel',
        'holds',
        'holds.place',
        'notices',
        'notices.post',
        'notices.clear',
        'incident.view',
        'incident.mark_sent',
        'audit',
        'security-keys',
        'security-keys.options',
        'security-keys.store',
        'security-keys.delete',
        'step-up',
        'enterprise',
    ];

    /** @var array<int, string> */
    private const EMERGENCY = [
        'status',
        'pause',
        'notices.post',
        'incident.view',
        'incident.mark_sent',
        'security-keys',
        'security-keys.options',
        'security-keys.store',
        'security-keys.delete',
        'step-up',
    ];

    public function can(string $role, string $ability): bool
    {
        if ($role === 'admin') {
            return true;
        }

        if ($role === 'emergency') {
            return in_array($ability, self::EMERGENCY, true);
        }

        return false;
    }

    /** @return array<string, bool> */
    public function capabilityMap(string $role): array
    {
        return [
            'pause' => $this->can($role, 'pause'),
            'resume' => $this->can($role, 'resume'),
            'changes' => $this->can($role, 'changes'),
            'holds' => $this->can($role, 'holds'),
            'notices' => $this->can($role, 'notices') || $this->can($role, 'notices.post'),
            'incident' => $this->can($role, 'incident.view'),
            'requests' => $this->can($role, 'requests'),
            'audit' => $this->can($role, 'audit'),
            'security_keys' => $this->can($role, 'security-keys'),
        ];
    }
}
