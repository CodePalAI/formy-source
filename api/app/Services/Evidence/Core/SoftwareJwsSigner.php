<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

use OpenSSLAsymmetricKey;

final class SoftwareJwsSigner implements JwsSigner
{
    private OpenSSLAsymmetricKey $privateKey;

    public function __construct(private readonly string $kid, string $privateKeyPem, ?string $passphrase = null)
    {
        $key = openssl_pkey_get_private($privateKeyPem, $passphrase ?? '');
        if ($key === false) {
            throw new EvidenceCoreException('invalid_der', 'Invalid private key');
        }
        $this->privateKey = $key;
    }

    public function kid(): string
    {
        return $this->kid;
    }

    public function signInput(string $signingInput): string
    {
        $signature = '';
        if (openssl_sign($signingInput, $signature, $this->privateKey, OPENSSL_ALGO_SHA384) !== true) {
            throw new EvidenceCoreException('bad_signature', 'Signing failed');
        }

        return $signature;
    }
}
