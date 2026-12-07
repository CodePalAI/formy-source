<?php

namespace App\Service\Auth;

use App\Integrations\OAuth\OAuthProviderService;

final readonly class NativeOAuthNamespaceSnapshot
{
    public function __construct(
        public OAuthProviderService $method,
        public string $provider,
        public string $authority,
        public string $clientId,
        public int $revision,
        public string $configKey,
    ) {
    }

    public function context(): array
    {
        return [
            'method' => $this->method->value,
            'provider' => $this->provider,
            'authority' => $this->authority,
            'client_id' => $this->clientId,
            'revision' => $this->revision,
            'config_key' => $this->configKey,
        ];
    }
}
