<?php

namespace App\Service\Mcp\Clients;

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use Closure;
use Illuminate\Support\Facades\DB;

final readonly class McpClientVersionStore
{
    public function __construct(
        private McpClientRepository $clients,
        private McpClientIdentifiers $identifiers,
        private McpClientProfiles $profiles,
        private McpOAuthConfig $config,
        private McpClientDatabaseBudget $database,
        private McpOAuthPolicy $policy,
    ) {
    }

    public function register(McpClientMetadata $metadata): McpOAuthClient
    {
        $profile = $this->profiles->get($metadata->profileId);
        if ($metadata->protocolId !== null || $metadata->mode === McpClientRegistrationMode::Cimd
            || ! $profile || $profile->fingerprint() !== $metadata->profileFingerprint) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return $this->database->transaction(function () use ($metadata, $profile) {
            DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
            $this->policy->assertProfile($profile);
            if (! $this->hasCapacity($profile)) {
                throw new McpOAuthException('registration_limit_exceeded', 429);
            }
            $client = $this->clients->register(
                $metadata->registration,
                $profile->id,
                McpClientScopes::registration(
                    $metadata->declaredScope === null ? [] : ['scope' => $metadata->declaredScope],
                    $profile->scopeCeiling ?? McpClientScopes::known(),
                ),
            );
            $metadata = $metadata->assigned($client->id);
            $issuer = $this->config->issuer();
            $identity = McpClientIdentity::query()->forceCreate([
                'id' => McpClientIdentifiers::key($issuer, $client->id),
                'issuer' => $issuer, 'protocol_client_id' => $client->id, 'version' => 0, 'state' => 'new',
            ]);
            $this->record($identity, $client, $metadata, null);

            return $client;
        });
    }

    /** Network has finished. This transaction never locks an actor, connection or token family. */
    public function activate(McpClientMetadata $metadata, int $cacheSeconds, Closure $assertLease, ?McpMetadataDeadline $deadline = null): McpOAuthClient
    {
        $profile = $this->profiles->get($metadata->profileId);
        if ($metadata->protocolId === null || $metadata->mode !== McpClientRegistrationMode::Cimd
            || ! $profile || $profile->fingerprint() !== $metadata->profileFingerprint
            || $cacheSeconds < 0 || $cacheSeconds > 300) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $issuer = $this->config->issuer();
        $key = McpClientIdentifiers::key($issuer, $metadata->protocolId);
        $client = $this->database->transaction(function () use ($metadata, $cacheSeconds, $assertLease, $profile, $issuer, $key) {
            DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
            $this->policy->assertProfile($profile);
            $identity = McpClientIdentity::query()->whereKey($key)->lockForUpdate()->first();
            $assertLease();
            if ($identity && ($identity->issuer !== $issuer || $identity->protocol_client_id !== $metadata->protocolId)) {
                throw new McpOAuthException('invalid_client', 401);
            }
            if (! $identity) {
                $identity = McpClientIdentity::query()->forceCreate([
                    'id' => $key, 'issuer' => $issuer, 'protocol_client_id' => $metadata->protocolId,
                    'state' => 'new', 'version' => 0,
                ]);
            }
            $previous = $identity->current_client_id
                ? McpOAuthClient::query()->whereKey($identity->current_client_id)->lockForUpdate()->first() : null;
            $assertLease();
            if ($identity->state === 'active' && (! $previous || $previous->revoked)) {
                throw new McpOAuthException('invalid_client', 401);
            }
            if (! in_array($identity->state, ['new', 'active', 'metadata_changed'], true)) {
                throw new McpOAuthException('invalid_client', 401);
            }
            $version = $previous ? McpClientMetadataVersion::query()->find($previous->id) : null;
            if ($previous && (! $version || $version->identity_id !== $identity->id
                || $version->version !== $identity->version || $version->issuer !== $issuer
                || $version->protocol_client_id !== $metadata->protocolId)) {
                throw new McpOAuthException('invalid_client', 401);
            }
            if ($identity->state === 'active' && $version && hash_equals($version->metadata_fingerprint, $metadata->fingerprint())) {
                $this->identifiers->assertCurrent($previous);
                $identity->forceFill(['fresh_until' => now('UTC')->addSeconds($cacheSeconds)])->save();
                $assertLease();

                return $previous;
            }
            if ($previous && ! $previous->revoked) {
                $previous->forceFill(['revoked' => true])->save();
                $identity->forceFill(['state' => 'metadata_changed', 'fresh_until' => null])->save();
            }
            if (! $this->hasCapacity($profile)) {
                $assertLease();

                return null;
            }
            $assertLease();
            $ceiling = McpClientScopes::ceiling($profile->scopeCeiling ?? McpClientScopes::known());
            $previousScopes = $previous ? McpClientScopes::ceiling($previous->scopes) : $ceiling;
            $scopes = array_values(array_intersect($previousScopes, $ceiling));
            $client = $this->clients->register(
                $metadata->registration,
                $profile->id,
                $scopes,
            );
            $this->record($identity, $client, $metadata, $cacheSeconds);
            $assertLease();

            return $client;
        }, $deadline);
        if ($client === null) {
            // A changed snapshot stays retired even when there is no capacity for its replacement.
            throw new McpOAuthException('registration_limit_exceeded', 429);
        }

        return $client;
    }

    private function hasCapacity(McpClientProfile $profile): bool
    {
        return McpOAuthClient::query()->count() < $this->config->limit('max_registered_clients', 10000)
            && McpOAuthClient::query()->where('registration_profile', $profile->id)->count() < $profile->maxClients;
    }

    private function record(McpClientIdentity $identity, McpOAuthClient $client, McpClientMetadata $metadata, ?int $cacheSeconds): void
    {
        $client->forceFill(['protocol_client_id' => $metadata->protocolId])->save();
        McpClientMetadataVersion::query()->forceCreate([
            'client_id' => $client->id, 'identity_id' => $identity->id, 'version' => $identity->version + 1,
            'issuer' => $identity->issuer, 'protocol_client_id' => $metadata->protocolId,
            'registration_mode' => $metadata->mode->value,
            'profile_id' => $metadata->profileId, 'profile_fingerprint' => $metadata->profileFingerprint,
            'metadata_fingerprint' => $metadata->fingerprint(), 'snapshot' => $metadata->snapshot(),
            'created_at' => now('UTC'),
        ]);
        $identity->forceFill([
            'current_client_id' => $client->id, 'version' => $identity->version + 1,
            'state' => 'active', 'fresh_until' => $cacheSeconds === null ? null : now('UTC')->addSeconds($cacheSeconds),
        ])->save();
    }
}
