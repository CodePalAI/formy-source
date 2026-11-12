<?php

namespace App\Services\Evidence\Support;

use App\Models\User;
use InvalidArgumentException;

/**
 * The actor shape recorded by the plane and the application:
 * `{ id, role, display }`, role one of owner, admin, emergency or system.
 */
final class EvidenceActor
{
    public const ROLES = ['owner', 'admin', 'emergency', 'system'];

    /**
     * @return array{id: string, role: string, display: string}
     */
    public static function fromUser(User $user, string $role): array
    {
        if (! in_array($role, self::ROLES, true) || $role === 'system') {
            throw new InvalidArgumentException("Invalid evidence actor role [$role].");
        }

        return [
            'id' => 'user:' . $user->getKey(),
            'role' => $role,
            'display' => mb_substr((string) $user->name, 0, 120),
        ];
    }

    /**
     * @return array{id: string, role: string, display: string}
     */
    public static function system(string $component): array
    {
        return [
            'id' => 'system:' . $component,
            'role' => 'system',
            'display' => 'Formy ' . $component,
        ];
    }

    /**
     * The signed-in user as the owner acting, or the named system component
     * when nobody is signed in (a queue, the console or a scheduled purge).
     *
     * @return array{id: string, role: string, display: string}
     */
    public static function currentOwnerOr(string $component): array
    {
        $user = app(\App\Service\Auth\CurrentActor::class)->user();

        return $user instanceof User ? self::fromUser($user, 'owner') : self::system($component);
    }
}
