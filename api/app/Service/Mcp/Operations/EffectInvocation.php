<?php

namespace App\Service\Mcp\Operations;

use stdClass;

final readonly class EffectInvocation
{
    public int $timeoutSeconds;

    public function __construct(
        public string $effectId,
        public string $effectKey,
        public stdClass $destination,
        public stdClass $payload,
    ) {
        $this->timeoutSeconds = 30;
    }
}
