<?php

namespace App\Service\Mcp\Schemas;

use Closure;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Encryption\Encrypter;
use InvalidArgumentException;
use JsonException;

final class CursorCodec
{
    public const MAX_TTL_SECONDS = 900;

    private readonly Encrypter $encrypter;

    /** $secret is dedicated random 32-byte key material, not a public ID or a default application key. */
    public function __construct(#[\SensitiveParameter] string $secret, private readonly Closure $clock)
    {
        if (strlen($secret) !== 32) {
            throw new InvalidArgumentException('Cursor encryption requires exactly 32 random bytes.');
        }
        $this->encrypter = new Encrypter(hash_hkdf('sha256', $secret, 32, 'formy-mcp-cursor-v1'), 'aes-256-gcm');
    }

    public function encode(CursorBinding $binding, CursorPosition $position, int $ttlSeconds = 300): string
    {
        if ($ttlSeconds < 1 || $ttlSeconds > self::MAX_TTL_SECONDS) {
            throw new InvalidArgumentException('Cursor lifetime must be between 1 and 900 seconds.');
        }
        $now = $this->now();
        $payload = (object) [
            'version' => 1, 'binding' => $binding->fingerprint, 'issued_at' => $now,
            'expires_at' => $now + $ttlSeconds, 'position' => $position->toObject(),
        ];
        $validated = (new SchemaValidator())->validate(self::schema(), $payload, limits: self::limits());
        $token = 'v1.'.$this->encrypter->encryptString(JsonValue::canonical($validated));
        (new SchemaValidator())->validate(Scalars::cursor(), $token);

        return $token;
    }

    public function decode(string $token, CursorBinding $binding): CursorPosition
    {
        $validator = new SchemaValidator();
        $validator->validate(Scalars::cursor(), $token, ErrorCode::InvalidCursor);
        $encoded = substr($token, 3);
        $decoded = base64_decode($encoded, true);
        if ($decoded === false || base64_encode($decoded) !== $encoded) {
            throw new ContractViolation(ErrorCode::InvalidCursor);
        }
        try {
            $wrapper = json_decode($decoded, false, 4, JSON_THROW_ON_ERROR);
            $wrapper = $validator->validate(ValueSchema::object([
                'iv' => ValueSchema::text(16, 16, '^[A-Za-z0-9+/]+$'),
                'value' => ValueSchema::text(3500, 1, '^[A-Za-z0-9+/=]+$'),
                'mac' => ValueSchema::text(0),
                'tag' => ValueSchema::text(24, 24, '^[A-Za-z0-9+/]+==$'),
            ]), $wrapper, ErrorCode::InvalidCursor);
            $canonicalWrapper = (object) ['iv' => $wrapper->iv, 'value' => $wrapper->value, 'mac' => '', 'tag' => $wrapper->tag];
            if (json_encode($canonicalWrapper, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES) !== $decoded) {
                throw new ContractViolation(ErrorCode::InvalidCursor);
            }
            foreach (['iv', 'value', 'tag'] as $key) {
                $raw = base64_decode($wrapper->{$key}, true);
                if ($raw === false || base64_encode($raw) !== $wrapper->{$key}) {
                    throw new ContractViolation(ErrorCode::InvalidCursor);
                }
            }
            $plaintext = $this->encrypter->decryptString($encoded);
            if (strlen($plaintext) > self::limits()->bytes) {
                throw new ContractViolation(ErrorCode::InvalidCursor);
            }
            $payload = json_decode($plaintext, false, 16, JSON_THROW_ON_ERROR);
        } catch (DecryptException|JsonException) {
            throw new ContractViolation(ErrorCode::InvalidCursor);
        }
        $payload = $validator->validate(self::schema(), $payload, ErrorCode::InvalidCursor, self::limits());
        $now = $this->now();
        if (! hash_equals($binding->fingerprint, $payload->binding) || $payload->version !== 1
            || $payload->issued_at > $now || $payload->expires_at <= $payload->issued_at
            || $payload->expires_at - $payload->issued_at > self::MAX_TTL_SECONDS
            || ! hash_equals(JsonValue::canonical($payload), $plaintext)) {
            throw new ContractViolation(ErrorCode::InvalidCursor);
        }
        if ($payload->expires_at <= $now) {
            throw new ContractViolation(ErrorCode::ExpiredCursor);
        }

        return new CursorPosition($payload->position->row_id, $payload->position->keys);
    }

    private static function schema(): ValueSchema
    {
        return ValueSchema::object([
            'version' => ValueSchema::integer(1, 1),
            'binding' => ValueSchema::text(64, 64, '^[a-f0-9]{64}$'),
            'issued_at' => ValueSchema::integer(1, 4102444800),
            'expires_at' => ValueSchema::integer(1, 4102444800),
            'position' => CursorPosition::schema(),
        ]);
    }

    private static function limits(): ContractLimits
    {
        return new ContractLimits(bytes: 2400, depth: 8, nodes: 100, arrayItems: 3, objectProperties: 6, stringBytes: 1024);
    }

    private function now(): int
    {
        $now = ($this->clock)();
        if (! is_int($now) || $now < 1 || $now > 4102443900) {
            throw new InvalidArgumentException('The cursor clock must provide a supported Unix timestamp.');
        }

        return $now;
    }
}
