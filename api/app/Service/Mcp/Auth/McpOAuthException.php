<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Http\McpSafeHttpException;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

final class McpOAuthException extends RuntimeException implements McpSafeHttpException, ShouldntReport
{
    public function __construct(
        public readonly string $error,
        public readonly int $status = 400,
    ) {
        parent::__construct($error);
    }

    public function render(): JsonResponse
    {
        return McpOAuthErrors::response($this);
    }

    public function toMcpResponse(Request $request): JsonResponse
    {
        return $this->render();
    }
}
