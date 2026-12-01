<?php

namespace App\Service\Mcp\Clients;

use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Plans\NativeEntitlementRoots;
use Closure;
use Illuminate\Support\Facades\DB;
use LogicException;

final readonly class McpCimdResolver
{
    public function __construct(
        private McpClientProfiles $profiles,
        private McpClientIdentifiers $identifiers,
        private McpClientMetadataFetcher $fetcher,
        private McpClientFetchBudget $budget,
        private McpMetadataCachePolicy $cache,
        private McpClientVersionStore $versions,
        private McpOAuthConfig $config,
        private McpOAuthPolicy $policy,
    ) {
    }

    /** Invoke before authorization/issuance lifecycle locks; live/worker validation is DB-only. */
    public function resolve(string $protocolId): McpOAuthClient
    {
        if (DB::transactionLevel() !== 0 || app(NativeEntitlementRoots::class)->current() !== null) {
            throw new LogicException('MCP metadata resolution must precede all database and native authority roots.');
        }
        $this->policy->assertActive();
        $url = McpClientMetadataUrl::from($protocolId);
        $profile = $this->profiles->forCimd($url);
        if ($client = $this->cached($protocolId)) {
            return $client;
        }
        $identity = $this->identifiers->identity($protocolId);
        if ($identity && $identity->state === 'active') {
            $previous = McpOAuthClient::query()->find($identity->current_client_id);
            if (! $previous || $previous->revoked) {
                throw new McpOAuthException('invalid_client', 401);
            }
        }

        return $this->budget->run(
            McpClientIdentifiers::key($this->config->issuer(), $protocolId),
            function (McpMetadataDeadline $deadline, Closure $assertLease) use ($url, $profile): McpOAuthClient {
                if ($client = $this->cached($url->value)) {
                    return $client;
                }
                $response = $this->fetcher->fetch($url, $profile, $deadline);
                $metadata = McpClientMetadata::cimd($url, $response->body, $profile);
                $assertLease();

                return $this->versions->activate($metadata, $this->cache->seconds($response), $assertLease, $deadline);
            }
        );
    }

    private function cached(string $protocolId): ?McpOAuthClient
    {
        $identity = $this->identifiers->identity($protocolId);
        if (! $identity || $identity->state !== 'active' || $identity->fresh_until === null
            || $identity->fresh_until->lte(now('UTC'))) {
            return null;
        }
        $client = $this->identifiers->findActiveProtocol($protocolId);
        if (! $client) {
            return null;
        }
        $version = McpClientMetadataVersion::query()->find($client->id);
        if (! $version || $version->registration_mode !== McpClientRegistrationMode::Cimd->value) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return $client;
    }
}
