<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class VerifiedJws
{
    /**
     * @param array<string, mixed> $header
     * @param array<string, mixed> $key
     */
    public function __construct(
        public readonly array $header,
        public readonly mixed $payload,
        public readonly string $payloadBytes,
        public readonly array $key,
    ) {
    }
}
