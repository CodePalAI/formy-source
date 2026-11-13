<?php

namespace App\Mcp\Tools;

use App\Service\Mcp\Runtime\McpOperationRecordContract;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use Laravel\Mcp\Server\Tool;
use LogicException;

final class OperationRecordTool extends Tool
{
    public function __construct(
        private readonly McpOperationRecordContract $contract,
        private readonly McpRuntimeLimits $limits,
    ) {
        $this->name = $contract->operation->plannedTool;
    }

    public function toArray(): array
    {
        $title = McpToolTitles::for($this->name());
        $descriptor = [
            'name' => $this->name(),
            'title' => $title,
            'description' => $this->contract->operation->intent
                .' The operation UUID grants no authority. Historical outcomes do not establish current form state or guarantee later artifact access.',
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
        if (strlen(json_encode($descriptor, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) > $this->limits->maxResponseBytes) {
            throw new LogicException('The operation record descriptor exceeds the configured response byte budget.');
        }

        return $descriptor;
    }
}
