<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPolicyState;
use Closure;
use LogicException;

/**
 * The rows one McpCredentialValidator::validateRecords() pass has read, so the
 * policy state, the client, its metadata version and its identity are read once
 * per validation instead of up to six times.
 *
 * Stack only: validateRecords() creates one per pass and hands it down as a
 * parameter. It is never stored on a service, bound in the container, cached or
 * serialised, so every other validation, including the next one in the same
 * request and the one withLocked() runs after its locks, reads every row again.
 * A row is loaded where its first read is today, and every check still runs on
 * it. A callee given a row asserts it is the row it would have loaded.
 */
final class McpCredentialReads
{
    private bool $policyRead = false;

    private ?McpOAuthPolicyState $policy = null;

    private ?string $clientId = null;

    private ?McpOAuthClient $client = null;

    private bool $metadataRead = false;

    private ?McpClientMetadataVersion $metadata = null;

    private ?string $identityKey = null;

    private ?McpClientIdentity $identity = null;

    /** @param Closure(): ?McpOAuthPolicyState $load */
    public function policy(Closure $load): ?McpOAuthPolicyState
    {
        if (! $this->policyRead) {
            $this->policy = $load();
            $this->policyRead = true;
        }
        if ($this->policy !== null && $this->policy->getKey() !== 'issuer') {
            throw new LogicException('The policy state read in this validation is not the issuer row.');
        }

        return $this->policy;
    }

    /** @param Closure(): ?McpOAuthClient $load */
    public function client(string $id, Closure $load): ?McpOAuthClient
    {
        if ($this->clientId === null) {
            $client = $load();
            $this->client = $client instanceof McpOAuthClient ? $client : null;
            $this->clientId = $id;
        }
        if ($this->clientId !== $id
            || ($this->client !== null && (string) $this->client->getKey() !== $id)) {
            throw new LogicException('The client read in this validation is not the client being validated.');
        }

        return $this->client;
    }

    /** @param Closure(): ?McpClientMetadataVersion $load */
    public function metadata(string $clientId, Closure $load): ?McpClientMetadataVersion
    {
        $this->client($clientId, static fn () => throw new LogicException('Metadata is read only after its client.'));
        if (! $this->metadataRead) {
            $this->metadata = $load();
            $this->metadataRead = true;
        }
        if ($this->metadata !== null && (string) $this->metadata->getKey() !== $clientId) {
            throw new LogicException('The metadata version read in this validation is not this client\'s.');
        }

        return $this->metadata;
    }

    /** @param Closure(): ?McpClientIdentity $load */
    public function identity(string $key, Closure $load): ?McpClientIdentity
    {
        if ($this->identityKey === null) {
            $this->identity = $load();
            $this->identityKey = $key;
        }
        if ($this->identityKey !== $key
            || ($this->identity !== null && (string) $this->identity->getKey() !== $key)) {
            throw new LogicException('The identity read in this validation is not this client\'s.');
        }

        return $this->identity;
    }

    public function __serialize(): array
    {
        throw new LogicException('Credential reads belong to one validation and are never serialised.');
    }

    public function __unserialize(array $data): void
    {
        throw new LogicException('Credential reads belong to one validation and are never serialised.');
    }

    public function __clone()
    {
        throw new LogicException('Credential reads belong to one validation and are never copied.');
    }
}
