<?php

namespace App\Service\Mcp\Http;

use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class McpArtifactHttpException extends HttpException implements McpSafeHttpException, ShouldntReport
{
    private const ERRORS = [
        400 => ['invalid_request', 'The artifact request is invalid.'],
        403 => ['access_denied', 'The request origin is not allowed.'],
        404 => ['not_found', 'Not found.'],
        405 => ['method_not_allowed', 'Only GET is supported.'],
        406 => ['not_acceptable', 'The requested representation is not available.'],
        413 => ['request_rejected', 'Artifact requests must not contain a body.'],
        415 => ['request_rejected', 'The request content encoding is not supported.'],
        431 => ['request_rejected', 'The request headers exceed the allowed limits.'],
        503 => ['operation_unavailable', 'Artifact retrieval is unavailable.'],
    ];

    public function __construct(int $status)
    {
        if (! isset(self::ERRORS[$status])) {
            throw new InvalidArgumentException('Unsupported artifact HTTP failure.');
        }

        parent::__construct($status, self::ERRORS[$status][1], headers: $status === 405 ? ['Allow' => 'GET'] : []);
    }

    public function toMcpResponse(Request $request): JsonResponse
    {
        [$error, $description] = self::ERRORS[$this->getStatusCode()];
        $response = new JsonResponse([
            'error' => $error,
            'error_description' => $description,
        ], $this->getStatusCode(), $this->getHeaders());
        McpArtifactHttpBoundary::secure($response);
        $response->prepare($request);

        return $response;
    }
}
