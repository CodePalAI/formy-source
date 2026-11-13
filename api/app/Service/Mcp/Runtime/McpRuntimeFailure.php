<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Http\McpSafeHttpException;
use App\Service\Mcp\Transport\McpRequestContext;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

final class McpRuntimeFailure extends RuntimeException implements McpSafeHttpException, ShouldntReport
{
    private function __construct(
        public readonly string $reason,
        public readonly int $status,
        public readonly int $rpcCode,
        string $message,
    ) {
        parent::__construct($message);
    }

    public static function unavailable(): self
    {
        return new self('operation_unavailable', 404, -32004, 'Operation is not available.');
    }

    public static function notFound(): self
    {
        return new self('not_found', 404, -32004, 'Not found.');
    }

    public static function denied(): self
    {
        return new self('access_denied', 403, -32003, 'Access denied.');
    }

    public static function entitlementRequired(): self
    {
        return new self('entitlement_required', 403, -32003, 'This operation requires a current entitlement.');
    }

    public function toMcpResponse(Request $request): JsonResponse
    {
        $context = McpRequestContext::fromRequest($request);
        $body = [
            'jsonrpc' => '2.0',
            'error' => [
                'code' => $this->rpcCode,
                'message' => $this->getMessage(),
                'data' => ['code' => $this->reason],
            ],
        ];
        if ($context->id !== null || !$context->modern) {
            $body['id'] = $context->id;
        }

        return new JsonResponse($body, $this->status, [
            'Cache-Control' => 'private, no-store, max-age=0',
            'Pragma' => 'no-cache',
            'Expires' => '0',
        ]);
    }
}
