<?php

namespace App\Service\Auth;

use App\Models\User;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementChanges;
use LogicException;

/** A transaction-scoped serialization mutex, not authentication or authorization. */
final class UserAuthorizationLock
{
    public function acquire(int $userId, bool $keyChange = false): User
    {
        $query = User::query();
        $connection = $query->getConnection();
        if ($connection->transactionLevel() < 1) {
            throw new LogicException('User authorization locks require an active transaction.');
        }
        app(NativeEntitlementRoots::class)->current()?->assertUserLock($userId, $keyChange);
        app(NativeEntitlementChanges::class)->assertUserIfActive($userId, $keyChange);

        // Exclude actor changes without blocking foreign-key references acquired after target locks.
        $lock = match ($connection->getDriverName()) {
            'pgsql' => $keyChange ? 'for update' : 'for no key update',
            'mysql', 'mariadb', 'sqlite' => true,
            default => throw new LogicException('Unsupported user authorization lock driver.'),
        };

        return $query->whereKey($userId)->lock($lock)->firstOrFail();
    }
}
