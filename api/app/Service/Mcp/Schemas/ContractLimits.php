<?php

namespace App\Service\Mcp\Schemas;

use InvalidArgumentException;

final readonly class ContractLimits
{
    public function __construct(
        public int $bytes = 65536,
        public int $depth = 16,
        public int $nodes = 10000,
        public int $arrayItems = 1000,
        public int $objectProperties = 256,
        public int $stringBytes = 16384,
    ) {
        foreach (get_object_vars($this) as $value) {
            if ($value < 1) {
                throw new InvalidArgumentException('Contract budgets must be positive.');
            }
        }
        if ($depth > 32 || $bytes > 1048576 || $nodes > 50000 || $arrayItems > 10000 || $objectProperties > 1000 || $stringBytes > $bytes) {
            throw new InvalidArgumentException('Contract budgets exceed the reviewed protocol ceiling.');
        }
    }

    public static function output(): self
    {
        return new self(bytes: 262144);
    }
}
