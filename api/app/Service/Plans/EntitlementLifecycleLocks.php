<?php

namespace App\Service\Plans;

interface EntitlementLifecycleLocks
{
    /** Opaque fixed identity of the lifecycle lock prefix, not an authority credential. */
    public function binding(): string;

    /** Locks only. No domain callback, consent/approval consumption, renewal or external effect. */
    public function acquire(): void;
}
