<?php

namespace App\Http\Controllers\Mcp;

use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpClientRegistration;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpTokenRevoker;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Clients\McpCimdResolver;
use App\Service\Mcp\Clients\McpClientProfiles;
use Illuminate\Http\Request;
use Symfony\Bridge\PsrHttpMessage\Factory\HttpFoundationFactory;
use Symfony\Bridge\PsrHttpMessage\Factory\PsrHttpFactory;

final class McpOAuthController extends McpControlController
{
    public function begin(Request $request, McpAuthorizationService $authorization)
    {
        return redirect()->away($authorization->begin((new PsrHttpFactory())->createRequest($request)));
    }

    public function token(Request $request, McpTokenService $tokens)
    {
        $response = $tokens->exchange((new PsrHttpFactory())->createRequest($request));

        return (new HttpFoundationFactory())->createResponse($response);
    }

    public function revoke(Request $request, McpTokenRevoker $tokens)
    {
        $tokens->revoke((new PsrHttpFactory())->createRequest($request));

        return response('', 200);
    }

    public function register(Request $request, McpClientRegistration $registration)
    {
        if (! config('mcp.formy.oauth.registration_enabled')) {
            throw new McpOAuthException('not_found', 404);
        }
        if (! $request->isJson() || $request->query->count() !== 0) {
            throw new McpOAuthException('invalid_request');
        }

        return response()->json($registration->register($request->json()->all(), dynamic: true), 201);
    }

    public function serverMetadata(Request $request, McpOAuthConfig $config)
    {
        if (($request->route('issuerPath') ?? '') !== ltrim(parse_url($config->issuer(), PHP_URL_PATH) ?: '', '/')) {
            abort(404);
        }

        return response()->json([
            'issuer' => $config->issuer(),
            'authorization_endpoint' => $config->endpoint('authorize'),
            'token_endpoint' => $config->endpoint('token'),
            'revocation_endpoint' => $config->endpoint('revoke'),
            ...(config('mcp.formy.oauth.registration_enabled') ? ['registration_endpoint' => $config->endpoint('register')] : []),
            'response_types_supported' => ['code'],
            'grant_types_supported' => ['authorization_code', 'refresh_token'],
            'token_endpoint_auth_methods_supported' => ['none', 'client_secret_basic', 'client_secret_post'],
            'revocation_endpoint_auth_methods_supported' => ['none', 'client_secret_basic', 'client_secret_post'],
            'code_challenge_methods_supported' => ['S256'],
            'scopes_supported' => app(McpClientProfiles::class)->grantableScopes(),
            'authorization_response_iss_parameter_supported' => true,
            ...(app()->bound(McpCimdResolver::class) && app(McpClientProfiles::class)->supportsCimd()
                ? ['client_id_metadata_document_supported' => true] : []),
        ]);
    }

    public function resourceMetadata(Request $request, McpOAuthConfig $config)
    {
        if (($request->route('resourcePath') ?? '') !== ltrim(parse_url($config->resource(), PHP_URL_PATH) ?: '', '/')) {
            abort(404);
        }

        return response()->json([
            'resource' => $config->resource(),
            'authorization_servers' => [$config->issuer()],
            'bearer_methods_supported' => ['header'],
            'scopes_supported' => app(McpClientProfiles::class)->grantableScopes(),
        ]);
    }
}
