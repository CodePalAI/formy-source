<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use Illuminate\Support\Str;

/** Frozen selection/provenance, never a substitute for current client authorization. */
final readonly class McpClientBinding
{
    private function __construct(
        public string $clientId,
        public string $protocolId,
        public string $issuer,
        public string $registrationMode,
        public ?int $metadataVersion,
        public ?string $metadataFingerprint,
        public ?string $profileFingerprint,
    ) {
    }

    public static function fromValue(mixed $value): self
    {
        $keys = is_array($value) ? array_keys($value) : [];
        sort($keys);
        if ($keys !== ['client_id', 'issuer', 'metadata_fingerprint', 'metadata_version', 'profile_fingerprint', 'protocol_id', 'registration_mode', 'version']
            || ($value['version'] ?? null) !== 1
            || ! is_string($value['client_id']) || ! Str::isUuid($value['client_id'])
            || ! is_string($value['protocol_id']) || $value['protocol_id'] === '' || strlen($value['protocol_id']) > 2048
            || ! is_string($value['issuer']) || $value['issuer'] === '' || strlen($value['issuer']) > 2048) {
            throw new McpOAuthException('invalid_client', 401);
        }
        if ($value['registration_mode'] === 'legacy_operator_profile') {
            if ($value['protocol_id'] !== $value['client_id'] || $value['metadata_version'] !== null
                || $value['metadata_fingerprint'] !== null || $value['profile_fingerprint'] !== null) {
                throw new McpOAuthException('invalid_client', 401);
            }
        } elseif (! is_string($value['registration_mode'])
            || McpClientRegistrationMode::tryFrom($value['registration_mode']) === null
            || ! is_int($value['metadata_version']) || $value['metadata_version'] < 1
            || ! is_string($value['metadata_fingerprint']) || ! preg_match('/\A[a-f0-9]{64}\z/', $value['metadata_fingerprint'])
            || ! is_string($value['profile_fingerprint']) || ! preg_match('/\A[a-f0-9]{64}\z/', $value['profile_fingerprint'])
            || ($value['registration_mode'] !== McpClientRegistrationMode::Cimd->value && $value['protocol_id'] !== $value['client_id'])) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return new self(
            $value['client_id'],
            $value['protocol_id'],
            $value['issuer'],
            $value['registration_mode'],
            $value['metadata_version'],
            $value['metadata_fingerprint'],
            $value['profile_fingerprint']
        );
    }

    public function value(): array
    {
        return [
            'version' => 1,
            'client_id' => $this->clientId,
            'protocol_id' => $this->protocolId,
            'issuer' => $this->issuer,
            'registration_mode' => $this->registrationMode,
            'metadata_version' => $this->metadataVersion,
            'metadata_fingerprint' => $this->metadataFingerprint,
            'profile_fingerprint' => $this->profileFingerprint,
        ];
    }
}
