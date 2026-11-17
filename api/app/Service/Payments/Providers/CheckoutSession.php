<?php

namespace App\Service\Payments\Providers;

use Carbon\CarbonInterface;

final class CheckoutSession
{
    public function __construct(
        public readonly string $sessionId,
        public readonly string $url,
        public readonly CarbonInterface $expiresAt,
    ) {
    }
}
