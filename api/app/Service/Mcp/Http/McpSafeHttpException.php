<?php

namespace App\Service\Mcp\Http;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

interface McpSafeHttpException
{
    public function toMcpResponse(Request $request): JsonResponse;
}
