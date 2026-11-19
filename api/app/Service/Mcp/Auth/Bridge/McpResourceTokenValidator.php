<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpAccessTokenProfile;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use League\OAuth2\Server\AuthorizationValidators\AuthorizationValidatorInterface;
use Psr\Http\Message\ServerRequestInterface;

final readonly class McpResourceTokenValidator implements AuthorizationValidatorInterface
{
    public function __construct(
        private McpAccessTokenProfile $profile,
        private McpClientRepository $clients,
        private McpClientIdentifiers $identifiers,
    ) {
    }

    public function validateAuthorization(ServerRequestInterface $request): ServerRequestInterface
    {
        if (count($request->getHeader('Authorization')) !== 1
            || preg_match('/\ABearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\z/iD', $request->getHeaderLine('Authorization'), $matches) !== 1) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $claims = $this->profile->verify($matches[1])->claims();
        $token = McpAccessToken::query()->find($claims->get('jti'));
        $client = $token === null ? null : $this->clients->findActive($token->client_id);
        if ($token === null || $token->revoked || ! $client instanceof McpOAuthClient
            || $claims->get('client_id') !== $this->identifiers->protocolId($client)) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return $request->withAttribute('oauth_access_token_id', $claims->get('jti'))
            ->withAttribute('oauth_client_id', $client->id)
            ->withAttribute('oauth_user_id', $claims->get('sub'))
            ->withAttribute('oauth_scopes', explode(' ', $claims->get('scope')));
    }
}
