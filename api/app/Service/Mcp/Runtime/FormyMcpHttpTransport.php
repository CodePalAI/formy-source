<?php

namespace App\Service\Mcp\Runtime;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Laravel\Mcp\Server\Transport\HttpTransport;
use LengthException;

final class FormyMcpHttpTransport extends HttpTransport
{
    private ?JsonResponse $httpError = null;

    public function __construct(Request $request, private readonly McpRuntimeLimits $limits)
    {
        parent::__construct($request);
    }

    public function send(string $message): void
    {
        if ($message === '' || strlen($message) > $this->limits->maxResponseBytes) {
            throw new LengthException('MCP response exceeds the configured bound.');
        }

        parent::send($message);
    }

    public function httpError(JsonResponse $response): void
    {
        $this->send($response->getContent());
        $this->httpError = $response;
    }

    protected function statusCode(): int
    {
        return $this->httpError?->getStatusCode() ?? parent::statusCode();
    }

    protected function getHeaders(): array
    {
        $headers = parent::getHeaders();
        if ($this->httpError !== null) {
            foreach ($this->httpError->headers->all() as $name => $values) {
                $headers[$name] = implode(', ', $values);
            }
        }

        return array_replace($headers, [
            'Cache-Control' => 'private, no-store, max-age=0',
            'Pragma' => 'no-cache',
            'Expires' => '0',
        ]);
    }
}
