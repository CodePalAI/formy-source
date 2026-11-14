<?php

namespace App\Service\Mcp\Authoring;

use App\Models\Forms\Form;
use stdClass;

final readonly class AuthoringPlan
{
    public function __construct(
        public Form $before,
        public Form $after,
        public stdClass $arguments,
        public array $batch,
        public array $references,
        public array $native,
    ) {
    }
}
