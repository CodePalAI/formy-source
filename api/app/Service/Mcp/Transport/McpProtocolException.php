<?php

namespace App\Service\Mcp\Transport;

use Illuminate\Http\JsonResponse;
use RuntimeException;

final class McpProtocolException extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly int $rpcCode = -32600,
        public readonly int $httpStatus = 400,
        public readonly int|string|null $requestId = null,
        public readonly ?array $data = null,
    ) {
        parent::__construct($message);
    }

    public function response(bool $legacy = false): JsonResponse
    {
        $body = ['jsonrpc' => '2.0'];
        if ($this->requestId !== null || $legacy) {
            $body['id'] = $this->requestId;
        }
        $body['error'] = [
            'code' => $this->rpcCode,
            'message' => $this->getMessage(),
        ];
        if ($this->data !== null) {
            $body['error']['data'] = $this->data;
        }

        $response = response()->json($body, $this->httpStatus);
        if ($this->httpStatus === 405) {
            $response->headers->set('Allow', 'POST');
        }

        return $response;
    }
}
