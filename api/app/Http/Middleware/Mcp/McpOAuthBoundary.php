<?php

namespace App\Http\Middleware\Mcp;

use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthErrors;
use App\Service\Mcp\Auth\McpOAuthException;
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use League\OAuth2\Server\Exception\OAuthServerException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

final class McpOAuthBoundary
{
    public function __construct(private McpOAuthConfig $config)
    {
    }

    public function handle(Request $request, Closure $next, string $mode = 'issuance'): Response
    {
        try {
            if (! config('mcp.formy.oauth.enabled')) {
                throw new McpOAuthException('not_found', 404);
            }
            if ($mode === 'issuance' && ! config('mcp.formy.oauth.issuance_enabled')) {
                throw new McpOAuthException('server_error', 503);
            }
            $limit = $this->config->limit('request_bytes', 65536);
            if (strlen($request->getContent()) > $limit || strlen($request->getQueryString() ?? '') > $limit) {
                throw new McpOAuthException('invalid_request', 413);
            }
            if ($request->isMethod('POST') && $request->routeIs('mcp.oauth.token', 'mcp.oauth.revoke')) {
                if (strtolower(trim(explode(';', (string) $request->header('Content-Type'))[0])) !== 'application/x-www-form-urlencoded'
                    || $request->query->count() !== 0) {
                    throw new McpOAuthException('invalid_request', 415);
                }
                $this->assertUniqueParameters($request->getContent());
            }
            if ($request->isMethod('GET')) {
                $this->assertUniqueParameters($request->server->get('QUERY_STRING', ''));
            }
            $response = $next($request);
        } catch (McpOAuthException|OAuthServerException|ValidationException|AuthorizationException|AuthenticationException|ModelNotFoundException|HttpExceptionInterface $exception) {
            $response = McpOAuthErrors::response($exception);
        }

        $response->headers->set('Cache-Control', 'no-store');
        $response->headers->set('Pragma', 'no-cache');
        $response->headers->set('Referrer-Policy', 'no-referrer');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('X-Content-Type-Options', 'nosniff');

        return $response;
    }

    private function assertUniqueParameters(string $encoded): void
    {
        $seen = [];
        foreach (explode('&', $encoded) as $entry) {
            if ($entry === '') {
                continue;
            }
            $key = urldecode(explode('=', $entry, 2)[0]);
            if (preg_match('/^[a-zA-Z][a-zA-Z0-9_]*$/D', $key) !== 1 || isset($seen[$key])) {
                throw new McpOAuthException('invalid_request');
            }
            $seen[$key] = true;
        }
    }
}
