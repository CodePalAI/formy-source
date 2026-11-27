<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Clients\McpClientBinding;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use Illuminate\Contracts\Hashing\Hasher;
use Laravel\Passport\Bridge\Client;
use Laravel\Passport\Bridge\ClientRepository;
use League\OAuth2\Server\Entities\ClientEntityInterface;

final class McpProtocolClientRepository extends ClientRepository
{
    public function __construct(
        McpClientRepository $clients,
        Hasher $hasher,
        private readonly McpClientIdentifiers $identifiers,
        private readonly ?McpClientBinding $binding,
    ) {
        parent::__construct($clients, $hasher);
    }

    public function getClientEntity(string $clientIdentifier): ?ClientEntityInterface
    {
        $client = $this->selected($clientIdentifier);

        return $client ? new Client(
            $clientIdentifier,
            $client->name,
            $client->redirect_uris,
            $client->confidential(),
            $client->provider,
            $client->grant_types,
        ) : null;
    }

    public function validateClient(string $clientIdentifier, ?string $clientSecret, ?string $grantType): bool
    {
        $client = $this->selected($clientIdentifier);

        return $client !== null && $client->confidential() && $clientSecret !== null && $clientSecret !== ''
            && $client->secret_expires_at !== null && $client->secret_expires_at->gt(now())
            && $this->hasher->check($clientSecret, $client->secret);
    }

    private function selected(string $protocolId): ?McpOAuthClient
    {
        if ($this->binding === null || $this->binding->protocolId !== $protocolId) {
            return null;
        }
        $client = $this->identifiers->assertBinding($this->binding);

        return $this->clients->findActive($client->id) ? $client : null;
    }
}
