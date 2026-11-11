<?php

namespace App\Service\Mcp\Operations;

final readonly class EffectClaim
{
    public function __construct(public string $effectId, public int $fence)
    {
    }
}
