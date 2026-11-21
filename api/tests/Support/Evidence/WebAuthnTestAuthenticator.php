<?php

declare(strict_types=1);

namespace Tests\Support\Evidence;

use App\Services\Evidence\Core\Base64Url;

final class WebAuthnTestAuthenticator
{
    private string $credentialId;
    private mixed $privateKey;
    private string $x;
    private string $y;
    private int $counter = 0;

    public function __construct(?string $credentialId = null)
    {
        $this->credentialId = $credentialId === null ? random_bytes(16) : Base64Url::decode($credentialId);
        $this->privateKey = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
        $details = openssl_pkey_get_details($this->privateKey);
        $this->x = str_pad((string) $details['ec']['x'], 32, "\0", STR_PAD_LEFT);
        $this->y = str_pad((string) $details['ec']['y'], 32, "\0", STR_PAD_LEFT);
    }

    public function credentialId(): string
    {
        return Base64Url::encode($this->credentialId);
    }

    public function attestation(string $challenge, string $origin, string $rpId, int $counter = 0): array
    {
        $this->counter = $counter;
        $authData = $this->authenticatorData($rpId, 0x45, $this->counter).str_repeat("\0", 16).pack('n', strlen($this->credentialId)).$this->credentialId.$this->cbor([
            1 => 2,
            3 => -7,
            -1 => 1,
            -2 => $this->x,
            -3 => $this->y,
        ]);
        $clientDataJSON = $this->clientData('webauthn.create', $challenge, $origin);
        $attestationObject = $this->cbor(['fmt' => 'none', 'attStmt' => [], 'authData' => $authData]);

        return [
            'id' => $this->credentialId(),
            'rawId' => $this->credentialId(),
            'type' => 'public-key',
            'response' => [
                'clientDataJSON' => Base64Url::encode($clientDataJSON),
                'attestationObject' => Base64Url::encode($attestationObject),
                'transports' => ['usb'],
            ],
            'clientExtensionResults' => [],
            'authenticatorAttachment' => 'cross-platform',
        ];
    }

    public function assertion(string $challenge, string $origin, string $rpId, ?int $counter = null): array
    {
        $this->counter = $counter ?? ($this->counter + 1);
        $authData = $this->authenticatorData($rpId, 0x05, $this->counter);
        $clientDataJSON = $this->clientData('webauthn.get', $challenge, $origin);
        openssl_sign($authData.hash('sha256', $clientDataJSON, true), $signature, $this->privateKey, OPENSSL_ALGO_SHA256);

        return [
            'id' => $this->credentialId(),
            'rawId' => $this->credentialId(),
            'type' => 'public-key',
            'response' => [
                'authenticatorData' => Base64Url::encode($authData),
                'clientDataJSON' => Base64Url::encode($clientDataJSON),
                'signature' => Base64Url::encode($signature),
                'userHandle' => null,
            ],
            'clientExtensionResults' => [],
        ];
    }

    private function authenticatorData(string $rpId, int $flags, int $counter): string
    {
        return hash('sha256', $rpId, true).chr($flags).pack('N', $counter);
    }

    private function clientData(string $type, string $challenge, string $origin): string
    {
        return json_encode(['type' => $type, 'challenge' => $challenge, 'origin' => $origin, 'crossOrigin' => false], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    }

    private function cbor(mixed $value): string
    {
        if (is_int($value)) {
            return $value >= 0 ? $this->cborType(0, $value) : $this->cborType(1, -1 - $value);
        }
        if (is_string($value)) {
            if (! mb_check_encoding($value, 'UTF-8') || preg_match('//u', $value) !== 1) {
                return $this->cborType(2, strlen($value)).$value;
            }

            return $this->cborType(3, strlen($value)).$value;
        }
        if (is_array($value)) {
            if (array_is_list($value)) {
                return $this->cborType(4, count($value)).implode('', array_map(fn (mixed $item): string => $this->cbor($item), $value));
            }
            $out = $this->cborType(5, count($value));
            foreach ($value as $key => $item) {
                $out .= $this->cbor(is_int($key) ? $key : (string) $key).$this->cbor($item);
            }

            return $out;
        }

        throw new \InvalidArgumentException('Unsupported CBOR value.');
    }

    private function cborType(int $type, int $length): string
    {
        $major = $type << 5;
        if ($length < 24) {
            return chr($major | $length);
        }
        if ($length < 256) {
            return chr($major | 24).chr($length);
        }
        if ($length < 65536) {
            return chr($major | 25).pack('n', $length);
        }

        return chr($major | 26).pack('N', $length);
    }
}
