<?php

namespace App\Service\Plans;

use RuntimeException;

/** A re-seal under a freeze found no live freeze held by its holder. */
final class NativeEntitlementFreezeMissing extends RuntimeException
{
    public function __construct(public readonly string $holder)
    {
        parent::__construct("No live entitlement write freeze is held by {$holder}; take it first with native-entitlements:freeze.");
    }
}
