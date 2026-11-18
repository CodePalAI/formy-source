<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class TrustBundle
{
    /** @param list<array<string, mixed>> $keys */
    private function __construct(public readonly string $environment, public readonly string $issuedAt, private readonly array $keys)
    {
    }

    public static function fromValue(JsonObject|array $value): self
    {
        $data = $value instanceof JsonObject ? $value->toArray() : $value;
        self::requireKeys($data, ['type', 'environment', 'issued_at', 'keys']);
        if ($data['type'] !== 'formy.evidence.trust-bundle/v1') {
            throw new EvidenceCoreException('schema', 'Invalid trust bundle type');
        }
        EvidenceSchema::assertEnvironment($data['environment'], '/environment');
        EvidenceTime::parse(self::string($data['issued_at'], '/issued_at'));
        if (! is_array($data['keys']) || ! array_is_list($data['keys'])) {
            throw new EvidenceCoreException('schema', 'Invalid trust bundle keys');
        }
        $keys = [];
        $seen = [];
        foreach ($data['keys'] as $i => $key) {
            if (! is_array($key) && ! $key instanceof JsonObject) {
                throw new EvidenceCoreException('schema', "/keys/{$i}: expected object");
            }
            $key = $key instanceof JsonObject ? $key->toArray() : $key;
            self::requireKeys($key, ['kid', 'purposes', 'jwk', 'not_before', 'retired_at', 'revoked_at']);
            $kid = self::string($key['kid'], "/keys/{$i}/kid");
            if (isset($seen[$kid])) {
                throw new EvidenceCoreException('schema', 'Duplicate kid');
            }
            $seen[$kid] = true;
            if (! is_array($key['purposes']) || ! array_is_list($key['purposes']) || $key['purposes'] === []) {
                throw new EvidenceCoreException('schema', "/keys/{$i}/purposes: invalid");
            }
            foreach ($key['purposes'] as $purpose) {
                if (! in_array($purpose, ['manifest', 'completion', 'inventory'], true)) {
                    throw new EvidenceCoreException('schema', "/keys/{$i}/purposes: invalid purpose");
                }
            }
            if (! is_array($key['jwk']) && ! $key['jwk'] instanceof JsonObject) {
                throw new EvidenceCoreException('schema', "/keys/{$i}/jwk: invalid");
            }
            $key['jwk'] = $key['jwk'] instanceof JsonObject ? $key['jwk']->toArray() : $key['jwk'];
            P384::jwkToPem($key['jwk']);
            EvidenceTime::parse(self::string($key['not_before'], "/keys/{$i}/not_before"));
            foreach (['retired_at', 'revoked_at'] as $timeKey) {
                if ($key[$timeKey] !== null) {
                    EvidenceTime::parse(self::string($key[$timeKey], "/keys/{$i}/{$timeKey}"));
                }
            }
            $keys[] = $key;
        }

        return new self($data['environment'], $data['issued_at'], $keys);
    }

    /** @return array<string, mixed> */
    public function key(string $kid): array
    {
        foreach ($this->keys as $key) {
            if ($key['kid'] === $kid) {
                return $key;
            }
        }

        throw new EvidenceCoreException('unknown_key');
    }

    public static function computeKid(string $env, string $purpose, string $yyyyMm, string $spkiDer): string
    {
        EvidenceSchema::assertEnvironment($env, '/environment');
        if (! in_array($purpose, ['manifest', 'completion', 'inventory'], true) || preg_match('/^\d{4}-\d{2}$/', $yyyyMm) !== 1) {
            throw new EvidenceCoreException('schema');
        }

        return "fmy-{$env}-{$purpose}-{$yyyyMm}-" . substr(hash('sha256', $spkiDer), 0, 8);
    }

    /** @param array<mixed> $data @param list<string> $keys */
    private static function requireKeys(array $data, array $keys): void
    {
        sort($keys);
        $actual = array_keys($data);
        sort($actual);
        if ($actual !== $keys) {
            throw new EvidenceCoreException('schema', 'Unexpected trust bundle members');
        }
    }

    private static function string(mixed $value, string $path): string
    {
        if (! is_string($value)) {
            throw new EvidenceCoreException('schema', "{$path}: expected string");
        }

        return $value;
    }
}
