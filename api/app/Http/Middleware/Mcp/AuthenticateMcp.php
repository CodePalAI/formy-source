<?php

namespace App\Http\Middleware\Mcp;

use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGuard;
use App\Service\Mcp\Auth\McpOAuthConfig;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class AuthenticateMcp
{
    public function __construct(private McpOAuthConfig $config)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        if (! config('mcp.formy.oauth.enabled')) {
            abort(404);
        }
        /** @var McpGuard $guard */
        $guard = auth('mcp');
        $guard->setRequest($request);
        $principal = $guard->user();
        if (! $principal instanceof McpOAuthPrincipal) {
            return response()->json(['error' => 'invalid_token'], 401)
                ->header('WWW-Authenticate', 'Bearer resource_metadata="'.$this->config->metadataUrl('resource').'", error="invalid_token"')
                ->header('Cache-Control', 'no-store');
        }
        McpConnection::query()->whereKey($principal->connection_id)->whereNull('revoked_at')->update(['last_used_at' => now()]);
        $request->setUserResolver(fn () => $principal);

        try {
            return $next($request);
        } finally {
            $request->attributes->remove(McpCredentialContext::REQUEST_ATTRIBUTE);
            $guard->forgetUser();
        }
    }
}
