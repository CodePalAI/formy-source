<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Projections\FieldSelection;
use stdClass;

final readonly class McpReadResult
{
    public function __construct(
        public stdClass $data,
        public ?FieldSelection $fields = null,
    ) {
    }
}
