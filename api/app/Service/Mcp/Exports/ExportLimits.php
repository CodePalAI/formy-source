<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Schemas\ContractLimits;
use InvalidArgumentException;

final readonly class ExportLimits
{
    public function __construct(
        public int $rows = 500,
        public int $snapshotBytes = 65536,
        public int $fileBytes = 262144,
        public int $activePerConnection = 10,
        public int $retentionSeconds = 3600,
    ) {
        foreach ([
            'rows' => 500, 'snapshotBytes' => 65536, 'fileBytes' => 262144,
            'activePerConnection' => 10, 'retentionSeconds' => 3600,
        ] as $name => $ceiling) {
            if ($this->{$name} < 1 || $this->{$name} > $ceiling) {
                throw new InvalidArgumentException('Export limits exceed the qualified resource bounds.');
            }
        }
    }

    public function snapshot(): ContractLimits
    {
        return new ContractLimits(bytes: $this->snapshotBytes, stringBytes: min(16384, $this->snapshotBytes));
    }

    public function ciphertextBytes(): int
    {
        return $this->fileBytes * 2 + 4096;
    }
}
