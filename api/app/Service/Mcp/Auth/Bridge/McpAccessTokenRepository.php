<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Models\Mcp\McpAccessToken;
use App\Service\Mcp\Auth\McpIssuance;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use Illuminate\Contracts\Events\Dispatcher;
use Laravel\Passport\Bridge\AccessTokenRepository;
use Laravel\Passport\Events\AccessTokenCreated;
use League\OAuth2\Server\Entities\AccessTokenEntityInterface;
use League\OAuth2\Server\Entities\ClientEntityInterface;

final class McpAccessTokenRepository extends AccessTokenRepository
{
    public function __construct(Dispatcher $events, private McpIssuance $issuance, private McpOAuthConfig $config)
    {
        parent::__construct($events);
    }

    public function getNewToken(ClientEntityInterface $clientEntity, array $scopes, ?string $userIdentifier = null): AccessTokenEntityInterface
    {
        return new McpAccessTokenEntity($userIdentifier, $scopes, $clientEntity, $this->config);
    }

    public function persistNewAccessToken(AccessTokenEntityInterface $accessTokenEntity): void
    {
        $family = $this->issuance->family;
        $clientId = $this->issuance->assertProtocolClient($accessTokenEntity->getClient()->getIdentifier());
        if (! $family || $family->principal_id !== $accessTokenEntity->getUserIdentifier()) {
            throw new McpOAuthException('invalid_grant');
        }
        $expiry = min($accessTokenEntity->getExpiryDateTime()->getTimestamp(), $family->expires_at->timestamp);
        $accessTokenEntity->setExpiryDateTime((new \DateTimeImmutable())->setTimestamp($expiry));
        $token = McpAccessToken::query()->forceCreate([
            'id' => $id = $accessTokenEntity->getIdentifier(),
            'user_id' => $userId = $accessTokenEntity->getUserIdentifier(),
            'client_id' => $clientId,
            'family_id' => $family->id,
            'scopes' => $accessTokenEntity->getScopes(),
            'revoked' => false,
            'expires_at' => $accessTokenEntity->getExpiryDateTime(),
        ]);
        if (! $token->exists) {
            throw new McpOAuthException('server_error', 503);
        }
        $this->events->dispatch(new AccessTokenCreated($id, $userId, $clientId));
    }
}
