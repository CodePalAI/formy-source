<?php

namespace App\Mcp\Tools;

use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Schemas\OperationSchema;
use Laravel\Mcp\Server\Tool;

final class ReadOperationTool extends Tool
{
    public function __construct(
        string $name,
        private readonly McpReadOperation $operation,
        private readonly OperationSchema $contract,
    ) {
        $this->name = $name;
    }

    public function toArray(): array
    {
        $title = McpToolTitles::for($this->name());

        return [
            'name' => $this->name(),
            'title' => $title,
            'description' => $this->operation->description(),
            'inputSchema' => $this->contract->inputJsonSchema(),
            'outputSchema' => $this->contract->outputJsonSchema(),
            'annotations' => [
                'title' => $title,
                'readOnlyHint' => true,
                'destructiveHint' => false,
                'idempotentHint' => true,
                'openWorldHint' => false,
            ],
        ];
    }
}
