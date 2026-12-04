<?php

namespace App\Service\Mcp\Runtime;

use Illuminate\Http\JsonResponse;
use Laravel\Mcp\Transport\JsonRpcResponse;

final class McpHttpErrorResponse extends JsonRpcResponse
{
    public function __construct(public readonly JsonResponse $response)
    {
        parent::__construct();
    }
}
