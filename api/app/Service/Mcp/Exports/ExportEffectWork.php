<?php

namespace App\Service\Mcp\Exports;

use SensitiveParameter;

/** Detached captured data and fence coordinates, never delegated authority. */
final readonly class ExportEffectWork
{
    public function __construct(
        public string $operationId,
        public string $artifactId,
        public int $fence,
        #[SensitiveParameter] public ExportPlan $plan,
        #[SensitiveParameter] public ExportSnapshot $snapshot,
    ) {
    }
}
