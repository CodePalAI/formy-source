<?php

namespace Tests\Helpers;

use Illuminate\Support\Facades\Cache;
use RuntimeException;

/**
 * The one-time code SignerIdentityVerifier issued, recovered from the digest
 * it cached, so a test can present the real code. A class rather than a
 * function in one test file: a shard or parallel worker that runs another
 * file alone would not have the function, and two files declaring it would
 * fail with "cannot redeclare".
 */
final class SignerCodes
{
    public static function issued(int $formId, string $email): string
    {
        $entry = Cache::get('signer_otp:' . $formId . ':' . hash('sha256', $email));
        $secret = (string) config('signature.identity_signing_secret');

        for ($i = 0; $i < 1000000; $i++) {
            $candidate = str_pad((string) $i, 6, '0', STR_PAD_LEFT);
            if (hash_equals($entry['code_hash'], hash_hmac('sha256', $candidate, $secret))) {
                return $candidate;
            }
        }

        throw new RuntimeException('Could not recover the issued code.');
    }
}
