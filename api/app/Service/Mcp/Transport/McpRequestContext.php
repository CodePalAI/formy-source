<?php

namespace App\Service\Mcp\Transport;

use Illuminate\Http\Request;
use LogicException;

final readonly class McpRequestContext
{
    public const ATTRIBUTE = 'formy.mcp.transport';

    public function __construct(
        public string $protocolVersion,
        public bool $modern,
        public string $method,
        public int|string|null $id,
        public string $bodyHash,
        public ?int $pageSize = null,
        public ?int $catalogOffset = null,
        public ?string $catalogSnapshot = null,
        public ?string $toolName = null,
    ) {
    }

    public static function fromRequest(Request $request): self
    {
        $context = $request->attributes->get(self::ATTRIBUTE);
        if (!$context instanceof self) {
            throw new LogicException('The MCP server requires the validated HTTP transport boundary.');
        }

        return $context;
    }
}
