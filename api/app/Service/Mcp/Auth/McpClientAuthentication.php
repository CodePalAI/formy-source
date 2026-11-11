<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Clients\McpClientBinding;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use Illuminate\Contracts\Hashing\Hasher;
use Psr\Http\Message\ServerRequestInterface;

final class McpClientAuthentication
{
    public function __construct(private McpClientIdentifiers $identifiers, private Hasher $hasher)
    {
    }

    public function protocolId(ServerRequestInterface $request): string
    {
        return $this->parameters($request)[0];
    }

    public function authenticate(ServerRequestInterface $request, ?McpClientBinding $binding = null): McpOAuthClient
    {
        [$id, $secret, $basic, $secretPresent] = $this->parameters($request);
        $client = $binding === null
            ? $this->identifiers->findActiveProtocol($id)
            : $this->identifiers->assertBinding($binding);
        if (! $client instanceof McpOAuthClient || $this->identifiers->protocolId($client) !== $id) {
            throw new McpOAuthException('invalid_client', 401);
        }
        $this->assertMethod($client, $secret, $basic, $secretPresent);

        return $client;
    }

    /** RFC7009 ownership proof only: never used by acquisition, guards or credential contexts. */
    public function authenticateRevocation(ServerRequestInterface $request, ?McpOAuthClient $issuedClient = null): McpOAuthClient
    {
        [$id, $secret, $basic, $secretPresent] = $this->parameters($request);
        $client = $issuedClient ?? $this->identifiers->findRevocationClient($id);
        if (! $client || $client->provider !== McpOAuthPrincipal::PROVIDER || $this->identifiers->protocolId($client) !== $id) {
            throw new McpOAuthException('invalid_client', 401);
        }
        $this->assertMethod($client, $secret, $basic, $secretPresent);

        return $client;
    }

    private function assertMethod(McpOAuthClient $client, mixed $secret, bool $basic, bool $secretPresent): void
    {
        $method = $client->token_endpoint_auth_method;
        if ($method === 'none') {
            if ($basic || $secretPresent || $client->confidential()) {
                throw new McpOAuthException('invalid_client', 401);
            }
        } elseif (($method === 'client_secret_basic' && $basic)
            || ($method === 'client_secret_post' && ! $basic)) {
            if (! $client->confidential() || ! is_string($secret) || $secret === ''
                || $client->secret_expires_at === null || $client->secret_expires_at->lte(now())
                || ! $this->hasher->check($secret, $client->secret)) {
                throw new McpOAuthException('invalid_client', 401);
            }
        } else {
            throw new McpOAuthException('invalid_client', 401);
        }
    }

    private function parameters(ServerRequestInterface $request): array
    {
        $body = (array) $request->getParsedBody();
        $authorization = $request->getHeaderLine('Authorization');
        $basic = $authorization !== '';
        $secret = null;
        if ($basic) {
            if (! preg_match('/^Basic ([A-Za-z0-9+\/=]+)$/iD', $authorization, $matches)
                || array_key_exists('client_secret', $body) || array_key_exists('client_id', $body)) {
                throw new McpOAuthException('invalid_client', 401);
            }
            $decoded = base64_decode($matches[1], true);
            if ($decoded === false || ! str_contains($decoded, ':')) {
                throw new McpOAuthException('invalid_client', 401);
            }
            [$id, $secret] = array_map('urldecode', explode(':', $decoded, 2));
        } else {
            $id = $body['client_id'] ?? null;
            $secret = $body['client_secret'] ?? null;
        }

        if (! is_string($id) || $id === '' || strlen($id) > 2048) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return [$id, $secret, $basic, array_key_exists('client_secret', $body)];
    }
}
