<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Http\McpSafeHttpException;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class OperationException extends HttpException implements McpSafeHttpException, ShouldntReport
{
    public function __construct(public readonly OperationFailure $failure)
    {
        parent::__construct($failure->status(), $failure->message());
    }

    public function toMcpResponse(Request $request): JsonResponse
    {
        return new JsonResponse([
            'error' => $this->failure->value,
            'error_description' => $this->failure->message(),
            'retryable' => false,
        ], $this->getStatusCode(), [
            'Cache-Control' => 'private, no-store, max-age=0',
            'Pragma' => 'no-cache',
        ]);
    }
}
