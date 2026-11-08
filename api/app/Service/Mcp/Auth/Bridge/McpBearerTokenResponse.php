<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Service\Mcp\Auth\McpOAuthConfig;
use League\OAuth2\Server\Entities\AccessTokenEntityInterface;
use League\OAuth2\Server\ResponseTypes\BearerTokenResponse;

final class McpBearerTokenResponse extends BearerTokenResponse
{
    public function __construct(private McpOAuthConfig $config)
    {
    }

    protected function getExtraParams(AccessTokenEntityInterface $accessToken): array
    {
        return [
            'scope' => implode(' ', array_map(fn ($scope) => $scope->getIdentifier(), $accessToken->getScopes())),
            'resource' => $this->config->resource(),
        ];
    }
}
