<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Models\Mcp\McpAuthCode;
use App\Service\Mcp\Auth\McpIssuance;
use App\Service\Mcp\Auth\McpOAuthException;
use Laravel\Passport\Bridge\AuthCodeRepository;
use League\OAuth2\Server\Entities\AuthCodeEntityInterface;

final class McpAuthCodeRepository extends AuthCodeRepository
{
    public function __construct(private McpIssuance $issuance)
    {
    }

    public function persistNewAuthCode(AuthCodeEntityInterface $authCodeEntity): void
    {
        $clientId = $this->issuance->assertProtocolClient($authCodeEntity->getClient()->getIdentifier());
        $code = McpAuthCode::query()->forceCreate([
            'id' => $authCodeEntity->getIdentifier(),
            'user_id' => $authCodeEntity->getUserIdentifier(),
            'client_id' => $clientId,
            'scopes' => json_encode($authCodeEntity->getScopes(), JSON_THROW_ON_ERROR),
            'revoked' => false,
            'expires_at' => $authCodeEntity->getExpiryDateTime(),
        ]);
        if (! $code->exists) {
            throw new McpOAuthException('server_error', 503);
        }
    }

    public function isAuthCodeRevoked(string $codeId): bool
    {
        $code = McpAuthCode::query()->find($codeId);
        if (! $code) {
            return true;
        }
        $this->issuance->lockConnection($code->user_id);
        $code = McpAuthCode::query()->whereKey($codeId)->lockForUpdate()->first();
        $this->issuance->authCode = $code;

        return ! $code || $code->revoked || $code->expires_at->lte(now())
            || $code->client_id !== $this->issuance->clientId;
    }
}
