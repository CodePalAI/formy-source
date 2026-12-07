<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpRefreshFamily;
use App\Models\Mcp\McpRefreshToken;
use App\Service\Mcp\Auth\McpIssuance;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use Illuminate\Contracts\Events\Dispatcher;
use Laravel\Passport\Bridge\RefreshTokenRepository;
use Laravel\Passport\Events\RefreshTokenCreated;
use League\OAuth2\Server\Entities\RefreshTokenEntityInterface;

final class McpRefreshTokenRepository extends RefreshTokenRepository
{
    public function __construct(Dispatcher $events, private McpIssuance $issuance, private McpOAuthConfig $config)
    {
        parent::__construct($events);
    }

    public function isRefreshTokenRevoked(string $tokenId): bool
    {
        $token = McpRefreshToken::query()->find($tokenId);
        $access = $token ? McpAccessToken::query()->find($token->access_token_id) : null;
        if (! $token || ! $access) {
            return true;
        }
        $this->issuance->lockConnection($access->user_id);
        $family = McpRefreshFamily::query()->whereKey($token->family_id)->lockForUpdate()->first();
        $token = McpRefreshToken::query()->whereKey($tokenId)->lockForUpdate()->first();
        if (! $family || ! $token || $family->principal_id !== $access->user_id
            || $access->client_id !== $this->issuance->clientId || $access->family_id !== $family->id) {
            return true;
        }
        $this->issuance->refreshToken = $token;
        $this->issuance->family = $family;
        if ($token->consumed_at !== null && $family->revoked_at === null) {
            $this->issuance->replayedFamilyId = $family->id;

            return true;
        }

        return $token->revoked || $token->expires_at->lte(now()) || $family->revoked_at !== null
            || $family->expires_at->lte(now())
            || $family->last_used_at->addSeconds($this->config->seconds('refresh_idle_seconds'))->lte(now());
    }

    public function revokeRefreshToken(string $tokenId): void
    {
        $updated = McpRefreshToken::query()->whereKey($tokenId)->where('revoked', false)
            ->whereNull('consumed_at')->update(['revoked' => true, 'consumed_at' => now()]);
        if ($updated !== 1) {
            throw new McpOAuthException('invalid_grant');
        }
    }

    public function persistNewRefreshToken(RefreshTokenEntityInterface $refreshTokenEntity): void
    {
        $family = $this->issuance->family;
        if (! $family || $family->revoked_at !== null) {
            throw new McpOAuthException('invalid_grant');
        }
        $expiry = min($refreshTokenEntity->getExpiryDateTime()->getTimestamp(), $family->expires_at->timestamp);
        $refreshTokenEntity->setExpiryDateTime((new \DateTimeImmutable())->setTimestamp($expiry));
        McpRefreshToken::query()->forceCreate([
            'id' => $id = $refreshTokenEntity->getIdentifier(),
            'access_token_id' => $accessId = $refreshTokenEntity->getAccessToken()->getIdentifier(),
            'family_id' => $family->id,
            'revoked' => false,
            'expires_at' => $refreshTokenEntity->getExpiryDateTime(),
        ]);
        $family->forceFill(['last_used_at' => now()])->save();
        $this->events->dispatch(new RefreshTokenCreated($id, $accessId));
    }
}
