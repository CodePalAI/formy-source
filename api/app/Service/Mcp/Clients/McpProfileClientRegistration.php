<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use stdClass;

final readonly class McpProfileClientRegistration
{
    public function __construct(private McpClientProfiles $profiles, private McpClientVersionStore $versions)
    {
    }

    public function register(stdClass $metadata, McpClientRegistrationMode $mode, ?string $profileId = null): array
    {
        if ($mode === McpClientRegistrationMode::Cimd
            || ! is_array($metadata->redirect_uris ?? null) || ! is_string($metadata->token_endpoint_auth_method ?? null)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $profile = $mode === McpClientRegistrationMode::Dynamic
            ? $this->profiles->forDynamic($metadata->redirect_uris, $metadata->token_endpoint_auth_method)
            : ($profileId === null ? null : $this->profiles->get($profileId));
        if (! $profile || ($mode === McpClientRegistrationMode::Dynamic && $profileId !== null)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $approved = McpClientMetadata::registered($metadata, $profile, $mode);
        $client = $this->versions->register($approved);

        return [
            'client_id' => $client->id,
            'client_id_issued_at' => $client->created_at->timestamp,
            ...$approved->registration,
            'scope' => implode(' ', $client->scopes),
            ...($client->confidential() ? [
                'client_secret' => $client->plainSecret,
                'client_secret_expires_at' => $client->secret_expires_at->timestamp,
            ] : []),
        ];
    }
}
