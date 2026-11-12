<?php

namespace App\Service\Mcp\Http;

use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use App\Service\Mcp\Transport\McpRequestContext;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class McpExceptionBoundary
{
    public static function report(Request $request, Throwable $exception): void
    {
        $event = McpLogEvent::failure($request, $exception, self::status($exception));
        Log::channel('exceptions')->error($event->message, ['mcp' => $event]);
    }

    public static function response(Request $request, Throwable $exception): JsonResponse
    {
        $status = self::status($exception);
        if ($status === 404 && McpRequestScope::isArtifact($request)) {
            $response = (new McpArtifactHttpException(404))->toMcpResponse($request);
            $response->prepare($request);

            return $response;
        }
        $reference = McpRequestScope::errorReference($request);
        $message = match ($status) {
            400, 422 => 'Invalid request.',
            401 => 'Authentication required.',
            403 => 'Access denied.',
            404 => 'Not found.',
            405 => 'Method not allowed.',
            413 => 'Request body too large.',
            415 => 'Unsupported content type.',
            429 => 'Rate limit exceeded.',
            503 => 'Service temporarily unavailable.',
            default => 'Internal server error.',
        };

        if (McpRequestScope::endpoint($request) === 'resource') {
            $body = [
                'jsonrpc' => '2.0',
                'error' => [
                    'code' => $status >= 500 ? -32603 : -32600,
                    'message' => $message,
                    'data' => ['error_reference' => $reference],
                ],
            ];
            $context = $request->attributes->get('formy.mcp.transport');
            if ($context instanceof McpRequestContext) {
                if ($context->id !== null || ! $context->modern) {
                    $body['id'] = $context->id;
                }
            } elseif (in_array($request->header('MCP-Protocol-Version'), ['2025-11-25', '2025-06-18'], true)) {
                $body['id'] = null;
            }
        } else {
            $body = [
                'error' => match (true) {
                    $status === 503 || $status === 429 => 'temporarily_unavailable',
                    $status >= 500 => 'server_error',
                    $status === 401 => 'invalid_token',
                    $status === 403 => 'access_denied',
                    default => 'invalid_request',
                },
                'error_description' => $message,
                'error_reference' => $reference,
            ];
        }

        $headers = [
            'Cache-Control' => 'private, no-store, max-age=0',
            'Pragma' => 'no-cache',
            'Expires' => '0',
        ];
        if ($exception instanceof HttpExceptionInterface) {
            foreach ($exception->getHeaders() as $name => $value) {
                if (strtolower($name) === 'retry-after' && (is_string($value) || is_int($value)) && preg_match('/^[0-9]{1,8}$/D', (string) $value)) {
                    $headers['Retry-After'] = (string) $value;
                }
                if (strtolower($name) === 'allow' && is_string($value) && preg_match('/^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)(?:, ?(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS))*$/D', $value)) {
                    $headers['Allow'] = $value;
                }
            }
        }

        $response = new JsonResponse($body, $status, $headers);
        if (McpRequestScope::isArtifact($request)) {
            McpArtifactHttpBoundary::secure($response)->prepare($request);
        }

        return $response;
    }

    private static function status(Throwable $exception): int
    {
        $status = match (true) {
            $exception instanceof AuthenticationException => 401,
            $exception instanceof AuthorizationException => $exception->status() ?? 403,
            $exception instanceof ModelNotFoundException => 404,
            $exception instanceof ValidationException => 422,
            $exception instanceof HttpExceptionInterface => $exception->getStatusCode(),
            default => 500,
        };

        return $status >= 400 && $status <= 599 ? $status : 500;
    }
}
