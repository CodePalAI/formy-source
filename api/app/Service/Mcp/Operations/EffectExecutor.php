<?php

namespace App\Service\Mcp\Operations;

interface EffectExecutor
{
    /** Use the persistent effect key and hard timeout. Never return a raw provider body. */
    public function execute(EffectInvocation $invocation): EffectOutcome;
}
