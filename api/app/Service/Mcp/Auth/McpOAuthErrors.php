<?php

namespace App\Service\Mcp\Auth;

use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;
use League\OAuth2\Server\Exception\OAuthServerException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class McpOAuthErrors
{
    public static function response(Throwable $exception): JsonResponse
    {
        [$error, $status] = match (true) {
            $exception instanceof McpOAuthException => [$exception->error, $exception->status],
            $exception instanceof OAuthServerException => [$exception->getErrorType(), $exception->getHttpStatusCode()],
            $exception instanceof ValidationException => ['invalid_request', 422],
            $exception instanceof AuthenticationException => ['invalid_token', 401],
            $exception instanceof AuthorizationException => ['access_denied', 403],
            $exception instanceof ModelNotFoundException => ['not_found', 404],
            $exception instanceof HttpExceptionInterface => ['request_rejected', $exception->getStatusCode()],
            default => ['server_error', 503],
        };
        if (! in_array($error, [
            'invalid_request', 'invalid_client', 'invalid_grant', 'invalid_target', 'invalid_scope', 'invalid_token',
            'access_denied', 'consent_conflict', 'reauthorization_required', 'invalid_redirect_uri',
            'invalid_client_metadata', 'registration_limit_exceeded', 'request_limit_exceeded', 'unsupported_grant_type',
            'unsupported_response_type', 'server_error', 'not_found', 'request_rejected', 'insufficient_scope',
            'operation_policy_unavailable', 'approval_required', 'temporarily_unavailable',
        ], true)) {
            [$error, $status] = ['server_error', 503];
        }
        $challenge = null;
        if ($error === 'invalid_token' && $status === 401) {
            try {
                $challenge = 'Bearer resource_metadata="'.app(McpOAuthConfig::class)->metadataUrl('resource').'", error="invalid_token"';
            } catch (McpOAuthException $configurationError) {
                if ($configurationError->error !== 'server_error') {
                    throw $configurationError;
                }
                [$error, $status] = ['server_error', 503];
            }
        }
        $description = match ($error) {
            'invalid_client' => 'Client authentication failed.',
            'invalid_grant' => 'The credential is invalid, expired, consumed, or revoked. Authorize again.',
            'invalid_target' => 'The resource must match the configured Formy MCP resource.',
            'invalid_scope' => 'The requested authority is not available.',
            'invalid_token' => 'A valid Formy MCP bearer token is required.',
            'access_denied' => 'This request is not authorized.',
            'insufficient_scope' => 'The current credential does not grant this authority.',
            'operation_policy_unavailable' => 'This operation is not available for delegated execution.',
            'approval_required' => 'Fresh first-party operation approval is required.',
            'consent_conflict' => 'The consent request changed, expired, or was already used. Start again.',
            'reauthorization_required' => 'Authorize this connection again in Formy.',
            'invalid_redirect_uri' => 'The callback is not registered for this client.',
            'invalid_client_metadata' => 'The client metadata does not meet the registration policy.',
            'registration_limit_exceeded', 'request_limit_exceeded' => 'The configured limit has been reached.',
            'unsupported_grant_type' => 'Only authorization code and refresh grants are supported.',
            'server_error' => 'The OAuth service is unavailable.',
            'temporarily_unavailable' => 'The OAuth issuer is quiesced or its configured policy has not been published.',
            'not_found' => 'Not found.',
            default => 'The request is invalid or unavailable.',
        };

        $response = response()->json(['error' => $error, 'error_description' => $description], $status)
            ->header('Cache-Control', 'no-store')
            ->header('Pragma', 'no-cache')
            ->header('Referrer-Policy', 'no-referrer')
            ->header('X-Content-Type-Options', 'nosniff');
        if ($challenge !== null) {
            $response->header('WWW-Authenticate', $challenge);
        }
        if ($error === 'invalid_client' && str_starts_with(strtolower((string) request()->header('Authorization')), 'basic ')) {
            $response->header('WWW-Authenticate', 'Basic realm="Formy MCP"');
        }

        return $response;
    }
}
