<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Clients\McpClientPreflight;
use Illuminate\Support\Facades\DB;
use League\OAuth2\Server\Exception\OAuthServerException;
use Nyholm\Psr7\Response;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

final class McpTokenService
{
    public function __construct(
        private McpOAuthServer $server,
        private McpOAuthConfig $config,
        private McpClientAuthentication $clients,
        private McpRevocationService $revocation,
        private McpClientPreflight $preflight,
    ) {
    }

    public function exchange(ServerRequestInterface $request): ResponseInterface
    {
        $body = (array) $request->getParsedBody();
        // Tokens are always bound to the one protected resource; an omitted resource means that one.
        if (array_key_exists('resource', $body)) {
            $this->config->assertResource($body['resource']);
        }
        if (! in_array($body['grant_type'] ?? null, ['authorization_code', 'refresh_token'], true)) {
            throw new McpOAuthException('unsupported_grant_type');
        }
        $binding = $this->preflight->resolve($this->clients->protocolId($request));
        $client = $this->clients->authenticate($request, $binding);
        $issuance = new McpIssuance($client->id, $this->config->resource(), $binding);
        try {
            return DB::transaction(fn () => $this->server->authorization($issuance)
                ->respondToAccessTokenRequest($request, new Response()));
        } catch (OAuthServerException $exception) {
            // This transaction is deliberately outside the failed exchange.
            // Otherwise its rollback would resurrect the compromised family.
            if ($issuance->replayedFamilyId !== null) {
                $this->revocation->family($issuance->replayedFamilyId, 'refresh_replay');
            }

            throw $exception;
        }
    }
}
