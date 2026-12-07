<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use League\OAuth2\Server\Entities\ClientEntityInterface;
use League\OAuth2\Server\Grant\AuthCodeGrant;
use League\OAuth2\Server\RequestTypes\AuthorizationRequestInterface;
use Psr\Http\Message\ServerRequestInterface;

final class McpAuthCodeGrant extends AuthCodeGrant
{
    protected function validateRedirectUri(string $redirectUri, ClientEntityInterface $client, ServerRequestInterface $request): void
    {
        $identifiers = app(McpClientIdentifiers::class);
        $stored = $identifiers->findActiveProtocol($client->getIdentifier());
        if ($stored !== null && $identifiers->allowsNativeLocalhost($stored, $redirectUri)) {
            return;
        }
        parent::validateRedirectUri($redirectUri, $client, $request);
    }

    public function validateAuthorizationRequest(ServerRequestInterface $request): AuthorizationRequestInterface
    {
        $params = $request->getQueryParams();
        if (($params['code_challenge_method'] ?? null) !== 'S256'
            || ! is_string($params['code_challenge'] ?? null)
            || preg_match('/^[A-Za-z0-9_-]{43}$/D', $params['code_challenge']) !== 1) {
            throw new McpOAuthException('invalid_request');
        }

        return parent::validateAuthorizationRequest($request);
    }
}
