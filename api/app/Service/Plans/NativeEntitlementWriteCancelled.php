<?php

namespace App\Service\Plans;

use RuntimeException;

final class NativeEntitlementWriteCancelled extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('Native entitlement mutation was cancelled.');
    }
}
