<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Auth\Bridge\McpAccessTokenRepository;
use App\Service\Mcp\Auth\Bridge\McpAuthCodeGrant;
use App\Service\Mcp\Auth\Bridge\McpAuthCodeRepository;
use App\Service\Mcp\Auth\Bridge\McpBearerTokenResponse;
use App\Service\Mcp\Auth\Bridge\McpProtocolClientRepository;
use App\Service\Mcp\Auth\Bridge\McpRefreshTokenRepository;
use App\Service\Mcp\Auth\Bridge\McpResourceTokenValidator;
use App\Service\Mcp\Auth\Bridge\McpScopeRepository;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use DateInterval;
use Illuminate\Contracts\Events\Dispatcher;
use Illuminate\Contracts\Hashing\Hasher;
use League\OAuth2\Server\AuthorizationServer;
use League\OAuth2\Server\Grant\RefreshTokenGrant;
use League\OAuth2\Server\ResourceServer;

final class McpOAuthServer
{
    public function __construct(
        private McpOAuthConfig $config,
        private McpClientRepository $clients,
        private Hasher $hasher,
        private Dispatcher $events,
        private McpPrincipalValidator $principals,
        private McpAccessTokenProfile $profile,
        private McpClientIdentifiers $identifiers,
    ) {
    }

    public function authorization(?McpIssuance $issuance = null): AuthorizationServer
    {
        $issuance ??= new McpIssuance();
        $refreshTokens = new McpRefreshTokenRepository($this->events, $issuance, $this->config);
        $server = new AuthorizationServer(
            new McpProtocolClientRepository($this->clients, $this->hasher, $this->identifiers, $issuance->clientBinding),
            new McpAccessTokenRepository($this->events, $issuance, $this->config),
            new McpScopeRepository($this->clients, $this->principals, $this->config, $issuance),
            $this->config->key('private'),
            $this->config->encryptionKey(),
            new McpBearerTokenResponse($this->config)
        );
        $server->revokeRefreshTokens(true);
        $code = new McpAuthCodeGrant(
            new McpAuthCodeRepository($issuance),
            $refreshTokens,
            new DateInterval('PT'.$this->config->seconds('authorization_code_seconds').'S')
        );
        $refresh = new RefreshTokenGrant($refreshTokens);
        foreach ([$code, $refresh] as $grant) {
            $grant->setRefreshTokenTTL(new DateInterval('PT'.$this->config->seconds('refresh_idle_seconds').'S'));
            $server->enableGrantType($grant, new DateInterval('PT'.$this->config->seconds('access_token_seconds').'S'));
        }

        return $server;
    }

    public function resource(): ResourceServer
    {
        return new ResourceServer(
            new McpAccessTokenRepository($this->events, new McpIssuance(), $this->config),
            $this->config->key('public'),
            new McpResourceTokenValidator($this->profile, $this->clients, $this->identifiers),
        );
    }
}
