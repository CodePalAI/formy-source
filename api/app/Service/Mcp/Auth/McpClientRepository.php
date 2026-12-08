<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use LogicException;
use Laravel\Passport\Client;
use Laravel\Passport\ClientRepository;

class McpClientRepository extends ClientRepository
{
    public function __construct(private readonly McpClientIdentifiers $identifiers, private readonly McpOAuthPolicy $policy)
    {
    }

    public function find(string|int $id): ?Client
    {
        // Do not memoize client suspension across requests or token rotations.
        return McpOAuthClient::query()->find($id);
    }

    /** $reads: only from inside one McpCredentialValidator pass; other callers read every row live. */
    public function findActive(string|int $id, ?McpCredentialReads $reads = null): ?Client
    {
        $this->policy->assertActive($reads);
        $client = $reads ? $reads->client((string) $id, fn () => $this->find($id)) : $this->find($id);

        if (! $client instanceof McpOAuthClient || $client->revoked || $client->provider !== McpOAuthPrincipal::PROVIDER) {
            return null;
        }
        try {
            $this->identifiers->assertCurrent($client, $reads);
        } catch (McpOAuthException $exception) {
            if ($exception->error !== 'invalid_client' || $exception->status !== 401) {
                throw $exception;
            }

            return null;
        }

        return $client;
    }

    public function register(array $metadata, string $profile, array $scopes): McpOAuthClient
    {
        $confidential = $metadata['token_endpoint_auth_method'] !== 'none';

        return McpOAuthClient::query()->forceCreate([
            'name' => $metadata['client_name'],
            'secret' => $confidential ? Str::random(64) : null,
            'secret_expires_at' => $confidential ? now()->addSeconds(app(McpOAuthConfig::class)->seconds('client_secret_seconds')) : null,
            'provider' => McpOAuthPrincipal::PROVIDER,
            'redirect_uris' => $metadata['redirect_uris'],
            'grant_types' => ['authorization_code', 'refresh_token'],
            'scopes' => $scopes,
            'token_endpoint_auth_method' => $metadata['token_endpoint_auth_method'],
            'application_type' => $metadata['application_type'],
            'registration_profile' => $profile,
            'revoked' => false,
        ]);
    }

    public function lockActive(string $id): ?McpOAuthClient
    {
        if (DB::transactionLevel() < 1) {
            throw new LogicException('Client authorization locks require an active transaction.');
        }
        if (! McpOAuthClient::whereKey($id)->sharedLock()->first(['id'])) {
            return null;
        }
        $client = $this->findActive($id);

        return $client instanceof McpOAuthClient ? $client : null;
    }
}
