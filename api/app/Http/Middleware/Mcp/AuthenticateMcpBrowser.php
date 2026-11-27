<?php

namespace App\Http\Middleware\Mcp;

use App\Models\User;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Tymon\JWTAuth\Exceptions\JWTException;
use Tymon\JWTAuth\JWTGuard;

final class AuthenticateMcpBrowser
{
    public const TOKEN_HASH = 'mcp.browser_token_hash';

    public function __construct(private McpOAuthConfig $config)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        $bearer = $request->bearerToken();
        if (! is_string($bearer) || $bearer === ''
            || preg_match('/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/iD', (string) $request->header('Authorization')) !== 1) {
            throw new McpOAuthException('access_denied', 401);
        }
        $origin = $request->header('Origin');
        if (($origin !== null && $origin !== $this->config->browserOrigin())
            || (! $request->isMethodSafe() && ($origin === null || ! $request->isJson()))) {
            throw new McpOAuthException('access_denied', 403);
        }

        /** @var JWTGuard $guard */
        $guard = auth('api');
        try {
            try {
                // Never accept a test/local/session-cached user without this JWT.
                $guard->forgetUser();
                $guard->setRequest($request)->setToken($bearer);
                $user = $guard->user();
                $payload = $guard->getPayload();
            } catch (JWTException) {
                throw new McpOAuthException('access_denied', 401);
            }
            if (! $user instanceof User || $user->is_blocked || $payload->get('impersonating')
                || $payload->get('admin_impersonating') || $payload->get('impersonator_id')) {
                throw new McpOAuthException('access_denied', 403);
            }

            $request->attributes->set(self::TOKEN_HASH, hash('sha256', $bearer));
            $request->setUserResolver(fn () => $user);

            return $next($request);
        } finally {
            $request->attributes->remove(self::TOKEN_HASH);
            $guard->forgetUser();
            $guard->unsetToken();
        }
    }
}
