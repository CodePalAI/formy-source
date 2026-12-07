<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\Mcp\McpRefreshToken;
use InvalidArgumentException;
use JsonException;
use League\OAuth2\Server\CryptTrait;
use Psr\Http\Message\ServerRequestInterface;

final class McpTokenRevoker
{
    use CryptTrait;

    public function __construct(
        private McpOAuthConfig $config,
        private McpClientAuthentication $clients,
        private McpRevocationService $revocation,
        private McpAccessTokenProfile $profile,
    ) {
        $this->setEncryptionKey($config->encryptionKey());
    }

    public function revoke(ServerRequestInterface $request): void
    {
        $protocolId = $this->clients->protocolId($request);
        $body = (array) $request->getParsedBody();
        $credential = $body['token'] ?? null;
        if (! is_string($credential) || $credential === '' || strlen($credential) > 16384) {
            throw new McpOAuthException('invalid_request');
        }
        if (str_contains($credential, '.')) {
            $claims = $this->verifiedAccessClaims($credential, $protocolId);
            if ($claims === null) {
                $this->clients->authenticateRevocation($request);

                return;
            }
            [$accessId, $principalId] = $claims;
            $access = McpAccessToken::whereKey($accessId)->where('user_id', $principalId)->first();
        } else {
            try {
                $payload = json_decode($this->decrypt($credential), true, 16, JSON_THROW_ON_ERROR);
            } catch (InvalidArgumentException|JsonException) {
                $this->clients->authenticateRevocation($request);

                return;
            }
            if (! is_array($payload) || ($payload['client_id'] ?? null) !== $protocolId
                || ! is_string($payload['refresh_token_id'] ?? null)
                || ! is_string($payload['access_token_id'] ?? null) || ! is_string($payload['user_id'] ?? null)) {
                $this->clients->authenticateRevocation($request);

                return;
            }
            $refresh = McpRefreshToken::query()->find($payload['refresh_token_id']);
            if ($refresh !== null && $refresh->access_token_id !== $payload['access_token_id']) {
                $this->clients->authenticateRevocation($request);

                return;
            }
            $accessId = $payload['access_token_id'];
            $principalId = $payload['user_id'];
            $access = McpAccessToken::whereKey($accessId)->where('user_id', $principalId)->first();
        }
        $grant = $access === null ? McpExecutionGrant::where('source_token_id', $accessId)
            ->where('principal_id', $principalId)->first() : null;
        $familyId = $access?->family_id ?? $grant?->family_id;
        $principal = $familyId === null ? null : McpOAuthPrincipal::find($principalId);
        $issuedClientId = $access?->client_id ?? $grant?->client_id;
        $client = $this->clients->authenticateRevocation(
            $request,
            $issuedClientId === null ? null : McpOAuthClient::query()->find($issuedClientId),
        );
        if ($principal && ($access?->client_id ?? $grant?->client_id) === $client->id && $principal->client_id === $client->id
            && $principal->resource_url === $this->config->resource() && $principal->issuer === $this->config->issuer()) {
            $this->revocation->family($familyId, 'client_revoked');
        }
    }

    /** Revocation-only proof of issuance; never creates an authenticated request or credential context. */
    private function verifiedAccessClaims(string $credential, string $clientId): ?array
    {
        $token = $this->profile->verifyRevocationProof($credential);
        if ($token === null) {
            return null;
        }
        $claims = $token->claims();
        $id = $claims->get('jti');
        $subject = $claims->get('sub');
        if ($claims->get('client_id') !== $clientId || ! is_string($id) || ! is_string($subject)) {
            return null;
        }

        return [$id, $subject];
    }
}
